use crate::{Error, LOST, Result, TIMEOUT};
use serde::Deserialize;
use serde_json::{Value, json};
use std::io::{ErrorKind, Read, Write};
use std::net::{Ipv4Addr, TcpStream};
use std::time::{Duration, Instant};
use tungstenite::{Message, WebSocket, client::client_with_config, protocol::WebSocketConfig};

const LIMIT: Duration = Duration::from_secs(3);
fn connect(port: u16) -> Result<TcpStream> {
    let stream =
        TcpStream::connect_timeout(&(Ipv4Addr::LOCALHOST, port).into(), LIMIT).map_err(|_| LOST)?;
    stream.set_read_timeout(Some(LIMIT)).map_err(|_| LOST)?;
    stream.set_write_timeout(Some(LIMIT)).map_err(|_| LOST)?;
    stream.set_nodelay(true).map_err(|_| LOST)?;
    Ok(stream)
}

fn endpoint(port: u16) -> Result<String> {
    let mut stream = connect(port)?;
    write!(
        stream,
        "GET /json/version HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n"
    )
    .map_err(|_| LOST)?;
    let mut data = Vec::new();
    let deadline = Instant::now() + LIMIT;
    let mut buf = [0; 2048];
    while data.len() < 16384 && Instant::now() < deadline {
        let n = stream.read(&mut buf).map_err(|_| LOST)?;
        if n == 0 {
            break;
        }
        data.extend_from_slice(&buf[..n]);
        if let Some(i) = data.windows(4).position(|w| w == b"\r\n\r\n")
            && let Ok(body) = serde_json::from_slice::<Value>(&data[i + 4..])
        {
            let url = body["webSocketDebuggerUrl"].as_str().ok_or(LOST)?;
            let prefix = format!("ws://127.0.0.1:{port}/devtools/browser/");
            if url
                .strip_prefix(&prefix)
                .is_some_and(|id| uuid::Uuid::parse_str(id).is_ok())
            {
                return Ok(url.to_owned());
            }
            break;
        }
    }
    Err(LOST)
}

fn empty_params() -> Value {
    json!({})
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Packet {
    id: Option<u64>,
    result: Option<Value>,
    error: Option<Value>,
    pub session_id: Option<String>,
    pub method: Option<String>,
    #[serde(default = "empty_params")]
    pub params: Value,
}

fn packet(t: &str) -> Result<Packet> {
    let p: Packet = serde_json::from_str(t).map_err(|_| LOST)?;
    match (p.id, p.method.as_deref()) {
        (None, Some(name)) if !name.is_empty() && p.params.is_object() => Ok(p),
        (Some(_), None) if p.result.is_some() != p.error.is_some() => Ok(p),
        _ => Err(LOST),
    }
}

pub struct Browser {
    socket: WebSocket<TcpStream>,
    pub calls: u64,
    pub broken: bool,
}

impl Browser {
    pub fn open(port: u16) -> Result<Self> {
        Self::open_url(port, endpoint(port)?)
    }
    pub(crate) fn open_owned(port: u16, id: uuid::Uuid) -> Result<Self> {
        Self::open_url(port, format!("ws://127.0.0.1:{port}/devtools/browser/{id}"))
    }
    fn open_url(port: u16, url: String) -> Result<Self> {
        let config = WebSocketConfig::default()
            .max_message_size(Some(4 << 20))
            .max_frame_size(Some(4 << 20));
        let (socket, _) =
            client_with_config(url.as_str(), connect(port)?, Some(config)).map_err(|_| LOST)?;
        socket
            .get_ref()
            .set_read_timeout(Some(Duration::from_millis(8)))
            .map_err(|_| LOST)?;
        Ok(Self {
            socket,
            calls: 0,
            broken: false,
        })
    }

    pub fn close_transport(&mut self) {
        self.broken = true;
        let _ = self.socket.get_ref().shutdown(std::net::Shutdown::Both);
    }
    pub fn poll(&mut self) -> Result<Option<Packet>> {
        if self.broken {
            return Err(LOST);
        }
        match self.socket.read() {
            Ok(Message::Text(t)) => {
                if let Ok(packet) = packet(&t) {
                    return Ok(Some(packet));
                }
            }
            Ok(Message::Ping(_) | Message::Pong(_)) => return Ok(None),
            Err(tungstenite::Error::Io(e))
                if matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) =>
            {
                return Ok(None);
            }
            _ => {}
        }
        self.broken = true;
        Err(LOST)
    }

    pub fn call(
        &mut self,
        sid: Option<&str>,
        method: &str,
        params: Value,
        event: impl FnMut(Packet),
    ) -> Result<Value> {
        self.call_until(sid, method, params, LIMIT, event)
    }
    pub fn call_until(
        &mut self,
        sid: Option<&str>,
        method: &str,
        params: Value,
        timeout: Duration,
        mut event: impl FnMut(Packet),
    ) -> Result<Value> {
        if self.broken {
            return Err(LOST);
        }
        self.calls += 1;
        let mut msg = json!({"id":self.calls,"method":method,"params":params});
        if let Some(id) = sid {
            msg["sessionId"] = json!(id)
        }
        if self.socket.send(Message::text(msg.to_string())).is_err() {
            self.broken = true;
            return Err(LOST);
        }
        let deadline = Instant::now() + timeout.min(Duration::from_secs(40));
        while Instant::now() < deadline {
            let Some(p) = self.poll()? else { continue };
            if p.id == Some(self.calls) && p.session_id.as_deref() == sid {
                if p.error.is_some() {
                    return Err(Error(
                        "CDP_ERROR",
                        "Check target lifetime and supported domains.",
                    ));
                }
                return p.result.ok_or(LOST);
            }
            if p.id.is_none() {
                event(p)
            }
        }
        self.broken = true;
        Err(TIMEOUT)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn incomplete_records_are_not_observations() {
        for v in [
            r#"{"method":"Network.loadingFinished""#,
            "{}",
            r#"{"id":2}"#,
            r#"{"method":"event","params":null}"#,
        ] {
            assert!(packet(v).is_err());
        }
        assert!(packet(r#"{"id":2,"result":{}}"#).is_ok());
        assert!(packet(r#"{"method":"Page.frameNavigated","params":{}}"#).is_ok());
    }
}
