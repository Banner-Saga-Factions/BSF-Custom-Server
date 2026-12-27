// The Windows installer that the official download page (/download, #465) names. This file is the
// only place its details are kept. The page is src/services/downloadPage.ts.
//
// To fill it in at release time (#47), replace the `null` with the published file's details. The
// values below only show the shape:
//
//     export const INSTALLER: InstallerRelease | null = {
//         releaseTag: "client-v1.1",
//         fileName: "BSF-Client-Setup-1.12.0.exe",
//         version: "1.12.0",
//         sha256: "<the 64 characters that Get-FileHash prints for the final setup file>",
//     };

export type InstallerRelease = {
    // The BSF-Client release that holds the file.
    releaseTag: string;
    fileName: string;
    version: string;
    // The file's fingerprint. Capital or small letters, either is fine.
    sha256: string;
};

// null means the installer is not out, and the page says so.
export const INSTALLER: InstallerRelease | null = {
    releaseTag: "client-v1.1",
    fileName: "BSF-Client-Setup-1.13.0.exe",
    version: "1.13.0",
    sha256: "ec90dd5109d17cdcc917d0f0883f95c3b3074b81d8e0511e6c64f033b4ffc771",
};

// What is wrong with these details, or null when nothing is. The page shows none of them unless
// all of them pass.
export function installerProblem(release: InstallerRelease): string | null {
    if (!/^[0-9a-f]{64}$/i.test(release.sha256)) return "sha256 is not 64 hex characters";
    if (!/^\d+\.\d+\.\d+$/.test(release.version)) return "version is not three numbers, like 1.12.0";
    if (release.fileName !== `BSF-Client-Setup-${release.version}.exe`) {
        return "fileName is not BSF-Client-Setup-<version>.exe, the name build-installer.ps1 gives it";
    }
    if (!/^client-v\d+(\.\d+)+$/.test(release.releaseTag)) return "releaseTag is not like client-v1.1";
    return null;
}
