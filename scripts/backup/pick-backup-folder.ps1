<#
.SYNOPSIS
    Opens the native Windows File Explorer folder picker dialog centered in front
    of the active browser window and prints a deterministic result line.

.OUTPUTS
    SELECTED_PATH|<full path>
    CANCELLED
    UNSUPPORTED|<reason>
#>
[CmdletBinding()]
param(
    [string]$InitialPath = ""
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)

try {
    $sessionId = (Get-Process -Id $PID).SessionId
    if (-not [Environment]::UserInteractive -or $sessionId -eq 0) {
        Write-Output "UNSUPPORTED|No interactive Windows desktop session available."
        exit 0
    }
} catch {
    Write-Output "UNSUPPORTED|Unable to inspect desktop session."
    exit 0
}

function Resolve-ExistingFolder {
    param([string]$Candidate)
    if (-not $Candidate -or $Candidate.Trim() -eq "") {
        return ""
    }
    $clean = $Candidate.Trim().Replace("/", "\")
    while ($clean -and $clean.Length -gt 0) {
        if (Test-Path -LiteralPath $clean -PathType Container) {
            return (Resolve-Path -LiteralPath $clean).Path
        }
        $parent = Split-Path -Path $clean -Parent
        if (-not $parent -or $parent -eq $clean) {
            break
        }
        $clean = $parent
    }
    return ""
}

$resolvedInitial = Resolve-ExistingFolder -Candidate $InitialPath

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$comTypeSource = @"
using System;
using System.Text;
using System.Runtime.InteropServices;

namespace RithamErpNativePicker {
    [ComImport]
    [Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IShellItem {
        void BindToHandler(IntPtr pbc, [In] ref Guid bhid, [In] ref Guid riid, out IntPtr ppv);
        void GetParent(out IShellItem ppsi);
        void GetDisplayName(uint sigdnName, [MarshalAs(UnmanagedType.LPWStr)] out string ppszName);
        void GetAttributes(uint sfgaoMask, out uint psfgaoAttribs);
        void Compare(IShellItem psi, uint hint, out int piOrder);
    }

    [ComImport]
    [Guid("42F85136-DB7E-439C-85F1-E4075D135FC8")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IFileDialog {
        [PreserveSig] uint Show([In] IntPtr parent);
        void SetFileTypes(uint cFileTypes, IntPtr rgFilterSpec);
        void SetFileTypeIndex(uint iFileType);
        void GetFileTypeIndex(out uint piFileType);
        void Advise(IntPtr pfde, out uint pdwCookie);
        void Unadvise(uint dwCookie);
        void SetOptions(uint fos);
        void GetOptions(out uint pfos);
        void SetDefaultFolder(IShellItem psi);
        void SetFolder(IShellItem psi);
        void GetFolder(out IShellItem ppsi);
        void GetCurrentSelection(out IShellItem ppsi);
        void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string pszName);
        void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string pszName);
        void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string pszTitle);
        void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string pszText);
        void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string pszLabel);
        void GetResult(out IShellItem ppsi);
        void AddPlace(IShellItem psi, int alignment);
        void SetDefaultExtension([MarshalAs(UnmanagedType.LPWStr)] string pszDefaultExtension);
        void Close(int hr);
        void SetClientGuid(ref Guid guid);
        void ClearClientData();
        void SetFilter(IntPtr pFilter);
    }

    public static class NativeFolderDialog {
        private static readonly Guid CLSID_FileOpenDialog = new Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7");
        private static readonly Guid IID_IShellItem = new Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE");
        private static readonly IntPtr HWND_TOPMOST = new IntPtr(-1);
        private const uint FOS_PICKFOLDERS = 0x00000020;
        private const uint FOS_FORCEFILESYSTEM = 0x00000040;
        private const uint FOS_PATHMUSTEXIST = 0x00000800;
        private const uint SIGDN_FILESYSPATH = 0x80058000;
        private const uint ERROR_CANCELLED = 0x800704C7;
        private const uint SWP_NOSIZE = 0x0001;
        private const uint SWP_NOMOVE = 0x0002;
        private const uint SWP_SHOWWINDOW = 0x0040;
        private const int SW_SHOWNORMAL = 1;

        private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

        [StructLayout(LayoutKind.Sequential)]
        private struct RECT {
            public int Left, Top, Right, Bottom;
        }

        [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = true)]
        private static extern int SHCreateItemFromParsingName(
            [MarshalAs(UnmanagedType.LPWStr)] string pszPath,
            IntPtr pbc,
            ref Guid riid,
            [MarshalAs(UnmanagedType.Interface)] out IShellItem ppv);

        [DllImport("kernel32.dll")]
        private static extern uint GetCurrentProcessId();

        [DllImport("kernel32.dll")]
        private static extern uint GetCurrentThreadId();

        [DllImport("user32.dll")]
        private static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

        [DllImport("user32.dll")]
        private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

        [DllImport("user32.dll")]
        private static extern bool IsWindowVisible(IntPtr hWnd);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

        [DllImport("user32.dll")]
        private static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

        [DllImport("user32.dll")]
        private static extern IntPtr GetForegroundWindow();

        [DllImport("user32.dll")]
        private static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);

        [DllImport("user32.dll")]
        private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

        [DllImport("user32.dll")]
        private static extern bool BringWindowToTop(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool SetForegroundWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);

        public static bool BringDialogToFront(IntPtr ownerHwnd, string dialogTitle) {
            uint myPid = GetCurrentProcessId();
            IntPtr found = IntPtr.Zero;

            EnumWindows((hWnd, lParam) => {
                uint pid;
                GetWindowThreadProcessId(hWnd, out pid);
                if (pid == myPid && hWnd != ownerHwnd && IsWindowVisible(hWnd)) {
                    var sb = new StringBuilder(256);
                    GetWindowText(hWnd, sb, 256);
                    string title = sb.ToString();
                    RECT rect;
                    if (GetWindowRect(hWnd, out rect)) {
                        int w = rect.Right - rect.Left;
                        int h = rect.Bottom - rect.Top;
                        if (w > 200 && h > 150 && (string.IsNullOrEmpty(dialogTitle) || title.Contains(dialogTitle) || title.Length > 0)) {
                            found = hWnd;
                            return false;
                        }
                    }
                }
                return true;
            }, IntPtr.Zero);

            if (found == IntPtr.Zero) {
                return false;
            }

            IntPtr fg = GetForegroundWindow();
            uint unused;
            uint fgTid = fg != IntPtr.Zero ? GetWindowThreadProcessId(fg, out unused) : 0;
            uint curTid = GetCurrentThreadId();
            bool attached = false;
            try {
                if (fgTid != 0 && fgTid != curTid) {
                    attached = AttachThreadInput(curTid, fgTid, true);
                }
                ShowWindow(found, SW_SHOWNORMAL);
                SetWindowPos(found, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW);
                BringWindowToTop(found);
                SetForegroundWindow(found);
            } finally {
                if (attached) {
                    AttachThreadInput(curTid, fgTid, false);
                }
            }
            return true;
        }

        public static string PickFolder(IntPtr ownerHwnd, string initialDir) {
            Type dialogType = Type.GetTypeFromCLSID(CLSID_FileOpenDialog);
            IFileDialog dialog = (IFileDialog)Activator.CreateInstance(dialogType);
            try {
                uint options;
                dialog.GetOptions(out options);
                dialog.SetOptions(options | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM | FOS_PATHMUSTEXIST);
                dialog.SetTitle("Select Backup Destination Folder");

                if (!string.IsNullOrWhiteSpace(initialDir)) {
                    IShellItem initialItem;
                    Guid shellGuid = IID_IShellItem;
                    if (SHCreateItemFromParsingName(initialDir, IntPtr.Zero, ref shellGuid, out initialItem) == 0 && initialItem != null) {
                        dialog.SetFolder(initialItem);
                    }
                }

                uint hr = dialog.Show(ownerHwnd);
                if (hr == ERROR_CANCELLED) {
                    return null;
                }
                if (hr != 0) {
                    Marshal.ThrowExceptionForHR((int)hr);
                }

                IShellItem resultItem;
                dialog.GetResult(out resultItem);
                if (resultItem == null) {
                    return null;
                }
                string selectedPath;
                resultItem.GetDisplayName(SIGDN_FILESYSPATH, out selectedPath);
                return selectedPath;
            } finally {
                if (dialog != null && Marshal.IsComObject(dialog)) {
                    Marshal.FinalReleaseComObject(dialog);
                }
            }
        }
    }
}
"@

if (-not ("RithamErpNativePicker.NativeFolderDialog" -as [type])) {
    Add-Type -TypeDefinition $comTypeSource -ReferencedAssemblies @("System.Windows.Forms")
}

$workArea = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
$centerX = [int]($workArea.Left + ($workArea.Width / 2))
$centerY = [int]($workArea.Top + ($workArea.Height / 2))

$owner = New-Object System.Windows.Forms.Form
$owner.Text = "Select Backup Destination Folder"
$owner.TopMost = $true
$owner.ShowInTaskbar = $true
$owner.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::FixedToolWindow
$owner.StartPosition = [System.Windows.Forms.FormStartPosition]::Manual
$owner.Location = New-Object System.Drawing.Point($centerX, $centerY)
$owner.Size = New-Object System.Drawing.Size(1, 1)
$owner.Opacity = 0

$frontTimer = New-Object System.Windows.Forms.Timer
$frontTimer.Interval = 60
$script:raiseAttempts = 0
$frontTimer.Add_Tick({
    $script:raiseAttempts++
    $raised = $false
    try {
        $raised = [RithamErpNativePicker.NativeFolderDialog]::BringDialogToFront($owner.Handle, "Select Backup Destination Folder")
    } catch {}
    if ($raised -or $script:raiseAttempts -ge 35) {
        $frontTimer.Stop()
    }
})

try {
    [System.Windows.Forms.Application]::EnableVisualStyles()
    $owner.Show()
    $owner.Activate()
    $frontTimer.Start()

    $selected = $null
    try {
        $selected = [RithamErpNativePicker.NativeFolderDialog]::PickFolder($owner.Handle, $resolvedInitial)
    } catch {
        # Graceful fallback to WinForms FolderBrowserDialog if COM dialog is unavailable
        $fallbackDlg = New-Object System.Windows.Forms.FolderBrowserDialog
        $fallbackDlg.Description = "Select Backup Destination Folder"
        $fallbackDlg.ShowNewFolderButton = $true
        if ($resolvedInitial) {
            $fallbackDlg.SelectedPath = $resolvedInitial
        }
        $dr = $fallbackDlg.ShowDialog($owner)
        if ($dr -eq [System.Windows.Forms.DialogResult]::OK) {
            $selected = $fallbackDlg.SelectedPath
        } else {
            $selected = $null
        }
        $fallbackDlg.Dispose()
    }

    if ($selected -and $selected.Trim() -ne "") {
        Write-Output ("SELECTED_PATH|" + $selected.Trim())
    } else {
        Write-Output "CANCELLED"
    }
} finally {
    $frontTimer.Stop()
    $frontTimer.Dispose()
    $owner.Close()
    $owner.Dispose()
}
