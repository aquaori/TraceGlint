# Investigating one run

After binding a target, starting capture and completing the action, substitute the actual run number for 1.

```sh
traceglint stop 1
traceglint run 1 examples/triage.glint
traceglint query 1 'network.requests | where method == "PUT" | select id,hop,path,status,initiator'
traceglint query 1 'network.requests | where method == "PUT" | expect status == 200'
traceglint query 1 'network.requests | where outcome == "cancelled" | count'
traceglint query 1 'console.events | where level == "error" | sort atMs asc | take 3'
traceglint inspect '@replace-with-returned-ref' 0
```

Use a new run for a retest. Check the server write count and reopen the saved item in Playwright. A log after an HTTP response only establishes an ordering in the chosen clock.

For a local application returning HTTP 200 with a numeric business code, explicitly authorize one path when starting the run. Use only an endpoint whose response you may read.

```sh
traceglint start 60 --read-code /list
# Trigger one request and wait for its completion, then substitute the new run ID.
traceglint stop 2
traceglint query 2 'network.requests | where path == "/list" | select status,code,codeState'
```

For the same count without the text parser, use the experimental plan interface. The lab includes a [typed client](../../lab/client.ts). It checks the plan shape in TypeScript. Rust validates the source, fields and operations.

```sh
traceglint query 1 'network.requests | where status >= 400 | count'
traceglint plan 1 '{"source":"network.requests","steps":[{"where":["status",">=",400]},"count"]}'
```

Use `batch` for an array of plans. [triage.glint](../../examples/triage.glint) computes the error count, longest request and log count without more page actions.
