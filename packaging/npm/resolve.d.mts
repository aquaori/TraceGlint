/** Exact Windows x64 release or development candidate identity pinned by the wrapper, never selected from PATH. */
export const nativeRelease:Readonly<{release:string;platform:'win32';arch:'x64';sha256:string;bytes:number}>;
/** Hashes the installed native binary first; does not download, install or execute it. */
export function nativeBinaryPath():Promise<string>;
