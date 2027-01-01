/** The selected independently pinned local platform binary, or unavailable. */
export type NativeRelease=Readonly<{
 release:string;platform:'win32'|'linux'|'darwin';arch:'x64'|'arm64';available:true;
 sha256:string;bytes:number;version?:string;commit?:string;
}|{
 release:string|null;platform:string;arch:string;available:false;
 sha256:null;bytes:null;version?:string;commit?:string;
}>;
export const nativeRelease:NativeRelease;
/** Hashes the installed platform binary first; never downloads, installs or executes it. */
export function nativeBinaryPath():Promise<string>;
