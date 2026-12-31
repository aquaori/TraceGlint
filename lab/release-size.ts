// Pure artifact check; no process, network or dependency install.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createHash } from 'node:crypto'
const binary=resolve(process.env.TRACEGLINT_BIN??('target/release/traceglint'+(process.platform==='win32'?'.exe':'')))
const contents=readFileSync(binary),bytes=contents.byteLength
const tier=bytes<10_000_000?'within-budget':'over-limit'
console.log(JSON.stringify({schema:'traceglint.release-size.v1',platform:process.platform,arch:process.arch,bytes,MB:bytes/1e6,MiB:bytes/1048576,targetBelowBytes:10_000_000,tier,sha256:createHash('sha256').update(contents).digest('hex')}))
if(tier==='over-limit')process.exitCode=1
