//! The few Windows calls the desktop needs, declared here instead of pulling in a big crate.

use std::ffi::c_void;
use std::os::windows::ffi::OsStrExt;
use std::path::Path;

pub type Handle = isize;

#[repr(C)]
struct ShellExecuteInfoW {
    cb_size: u32,
    f_mask: u32,
    hwnd: Handle,
    lp_verb: *const u16,
    lp_file: *const u16,
    lp_parameters: *const u16,
    lp_directory: *const u16,
    n_show: i32,
    h_inst_app: Handle,
    lp_id_list: *mut c_void,
    lp_class: *const u16,
    hkey_class: Handle,
    dw_hot_key: u32,
    h_icon_or_monitor: Handle,
    h_process: Handle,
}

#[repr(C)]
struct ShFileOpStructW {
    hwnd: Handle,
    w_func: u32,
    p_from: *const u16,
    p_to: *const u16,
    f_flags: u16,
    f_any_operations_aborted: i32,
    h_name_mappings: *mut c_void,
    lpsz_progress_title: *const u16,
}

#[repr(C)]
struct ProcessEntry32W {
    dw_size: u32,
    cnt_usage: u32,
    th32_process_id: u32,
    th32_default_heap_id: usize,
    th32_module_id: u32,
    cnt_threads: u32,
    th32_parent_process_id: u32,
    pc_pri_class_base: i32,
    dw_flags: u32,
    sz_exe_file: [u16; 260],
}

#[repr(C)]
#[derive(Default)]
struct SystemTime {
    year: u16,
    month: u16,
    day_of_week: u16,
    day: u16,
    hour: u16,
    minute: u16,
    second: u16,
    ms: u16,
}

#[link(name = "shell32")]
extern "system" {
    fn ShellExecuteW(hwnd: Handle, op: *const u16, file: *const u16, params: *const u16, dir: *const u16, show: i32) -> Handle;
    fn ShellExecuteExW(info: *mut ShellExecuteInfoW) -> i32;
    fn SHFileOperationW(op: *mut ShFileOpStructW) -> i32;
}

#[link(name = "user32")]
extern "system" {
    fn ShowWindow(hwnd: Handle, cmd: i32) -> i32;
    fn SetForegroundWindow(hwnd: Handle) -> i32;
    fn keybd_event(vk: u8, scan: u8, flags: u32, extra: usize);
    fn EnumWindows(cb: extern "system" fn(Handle, isize) -> i32, lparam: isize) -> i32;
    fn GetWindowThreadProcessId(hwnd: Handle, pid: *mut u32) -> u32;
    fn IsWindowVisible(hwnd: Handle) -> i32;
    fn GetWindow(hwnd: Handle, cmd: u32) -> Handle;
    fn AllowSetForegroundWindow(pid: u32) -> i32;
    fn GetClassNameW(hwnd: Handle, name: *mut u16, max: i32) -> i32;
}

#[link(name = "kernel32")]
extern "system" {
    fn WaitForSingleObject(h: Handle, ms: u32) -> u32;
    fn CloseHandle(h: Handle) -> i32;
    fn GetLogicalDrives() -> u32;
    fn GetDriveTypeW(root: *const u16) -> u32;
    fn GetVolumeInformationW(root: *const u16, name: *mut u16, name_len: u32, serial: *mut u32, max_comp: *mut u32,
                             flags: *mut u32, fs_name: *mut u16, fs_len: u32) -> i32;
    fn CreateToolhelp32Snapshot(flags: u32, pid: u32) -> Handle;
    fn Process32FirstW(snap: Handle, pe: *mut ProcessEntry32W) -> i32;
    fn Process32NextW(snap: Handle, pe: *mut ProcessEntry32W) -> i32;
    fn GetLocalTime(st: *mut SystemTime);
    fn GetDiskFreeSpaceExW(dir: *const u16, avail: *mut u64, total: *mut u64, free: *mut u64) -> i32;
}

/// Free space on the drive a folder is on (what this user may use), in bytes.
pub fn disk_free(dir: &Path) -> Option<u64> {
    let w = wide(&dir.to_string_lossy());
    let (mut avail, mut total, mut free) = (0u64, 0u64, 0u64);
    (unsafe { GetDiskFreeSpaceExW(w.as_ptr(), &mut avail, &mut total, &mut free) } != 0).then_some(avail)
}

pub fn wide(s: &str) -> Vec<u16> {
    std::ffi::OsStr::new(s).encode_wide().chain(Some(0)).collect()
}

fn opt_wide(s: Option<&str>) -> Option<Vec<u16>> {
    s.map(wide)
}

fn ptr(v: &Option<Vec<u16>>) -> *const u16 {
    v.as_ref().map_or(std::ptr::null(), |v| v.as_ptr())
}

/// Like a double-click in Explorer (os.startfile): open the file, with parameters, in a folder.
pub fn shell_open(file: &str, params: &str, dir: &str) -> Result<(), String> {
    let (op, f, d) = (wide("open"), wide(file), wide(dir));
    let p = if params.is_empty() { None } else { Some(wide(params)) };
    let r = unsafe { ShellExecuteW(0, op.as_ptr(), f.as_ptr(), ptr(&p), d.as_ptr(), 1) };
    if r as usize <= 32 {
        return Err(format!("Windows error {r}"));
    }
    Ok(())
}

/// Open a file as Explorer would; returns the process handle when Windows gives one (close it after waiting).
pub fn shell_open_process(file: &str, params: Option<&str>, dir: &str) -> Result<Option<Handle>, ()> {
    let (verb, f, d) = (wide("open"), wide(file), wide(dir));
    let p = opt_wide(params);
    let mut sei = ShellExecuteInfoW {
        cb_size: std::mem::size_of::<ShellExecuteInfoW>() as u32,
        f_mask: 0x40, // SEE_MASK_NOCLOSEPROCESS
        hwnd: 0,
        lp_verb: verb.as_ptr(),
        lp_file: f.as_ptr(),
        lp_parameters: ptr(&p),
        lp_directory: d.as_ptr(),
        n_show: 1,
        h_inst_app: 0,
        lp_id_list: std::ptr::null_mut(),
        lp_class: std::ptr::null(),
        hkey_class: 0,
        dw_hot_key: 0,
        h_icon_or_monitor: 0,
        h_process: 0,
    };
    if unsafe { ShellExecuteExW(&mut sei) } == 0 {
        return Err(());
    }
    Ok(if sei.h_process != 0 { Some(sei.h_process) } else { None })
}

pub fn wait_and_close(h: Handle) {
    unsafe {
        WaitForSingleObject(h, 0xFFFF_FFFF);
        CloseHandle(h);
    }
}

/// Into the Recycle Bin, so it can be put back.
pub fn recycle(path: &Path) -> Result<(), String> {
    let mut from = wide(&path.to_string_lossy());
    from.push(0); // double-0 ended list
    let mut op = ShFileOpStructW {
        hwnd: 0,
        w_func: 3, // FO_DELETE
        p_from: from.as_ptr(),
        p_to: std::ptr::null(),
        f_flags: 0x40 | 0x10 | 0x4 | 0x400, // ALLOWUNDO|NOCONFIRMATION|SILENT|NOERRORUI
        f_any_operations_aborted: 0,
        h_name_mappings: std::ptr::null_mut(),
        lpsz_progress_title: std::ptr::null(),
    };
    let r = unsafe { SHFileOperationW(&mut op) };
    if r != 0 || op.f_any_operations_aborted != 0 {
        let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        return Err(format!("Couldn't move '{name}' to the Recycle Bin."));
    }
    Ok(())
}

/// (root like "C:\", is a CD drive, volume label) of each drive.
pub fn drives() -> Vec<(String, bool, String)> {
    let mask = unsafe { GetLogicalDrives() };
    let mut out = vec![];
    for i in 0..26u32 {
        if mask & (1 << i) == 0 {
            continue;
        }
        let root = format!("{}:\\", (b'A' + i as u8) as char);
        let w = wide(&root);
        let kind = unsafe { GetDriveTypeW(w.as_ptr()) };
        let mut buf = [0u16; 261];
        let ok = unsafe {
            GetVolumeInformationW(w.as_ptr(), buf.as_mut_ptr(), 261, std::ptr::null_mut(), std::ptr::null_mut(),
                                  std::ptr::null_mut(), std::ptr::null_mut(), 0)
        };
        let label = if ok != 0 {
            let n = buf.iter().position(|&c| c == 0).unwrap_or(0);
            String::from_utf16_lossy(&buf[..n])
        } else {
            String::new()
        };
        out.push((root, kind == 5, label));
    }
    out
}

/// Process ids of the running programs with this file name (rust-dos.exe).
pub fn pids_where(want: impl Fn(&str) -> bool) -> std::collections::HashSet<u32> {
    let mut out = std::collections::HashSet::new();
    unsafe {
        let snap = CreateToolhelp32Snapshot(0x2, 0); // TH32CS_SNAPPROCESS
        if snap == -1 || snap == 0 {
            return out;
        }
        let mut pe: ProcessEntry32W = std::mem::zeroed();
        pe.dw_size = std::mem::size_of::<ProcessEntry32W>() as u32;
        let mut ok = Process32FirstW(snap, &mut pe);
        while ok != 0 {
            let n = pe.sz_exe_file.iter().position(|&c| c == 0).unwrap_or(260);
            if want(&String::from_utf16_lossy(&pe.sz_exe_file[..n])) {
                out.insert(pe.th32_process_id);
            }
            ok = Process32NextW(snap, &mut pe);
        }
        CloseHandle(snap);
    }
    out
}

/// A visible top-level window of one of these processes (not an owned one, such as a dialog), if there is one.
pub fn window_of(pids: &std::collections::HashSet<u32>) -> Handle {
    struct Find<'a> {
        pids: &'a std::collections::HashSet<u32>,
        found: Handle,
    }
    extern "system" fn each(h: Handle, l: isize) -> i32 {
        let f = unsafe { &mut *(l as *mut Find) };
        let mut pid = 0u32;
        unsafe { GetWindowThreadProcessId(h, &mut pid) };
        if f.pids.contains(&pid) && unsafe { IsWindowVisible(h) } != 0 && unsafe { GetWindow(h, 4) } == 0 {
            // GW_OWNER 4: none
            f.found = h;
            return 0;
        }
        1
    }
    let mut f = Find { pids, found: 0 };
    unsafe { EnumWindows(each, &mut f as *mut Find as isize) };
    f.found
}

/// Let the programs a launch starts take the foreground (this one has it while you click Play).
pub fn allow_foreground() {
    unsafe { AllowSetForegroundWindow(u32::MAX) }; // ASFW_ANY
}

/// Bring a window to the front with the keyboard focus, as bring_back does, without restoring it.
pub fn activate(hwnd: Handle) {
    if hwnd == 0 {
        return;
    }
    unsafe {
        keybd_event(0x12, 0, 0, 0);
        keybd_event(0x12, 0, 2, 0);
        SetForegroundWindow(hwnd);
    }
}

pub fn minimize(hwnd: isize) {
    if hwnd != 0 {
        unsafe { ShowWindow(hwnd, 6) }; // SW_MINIMIZE
    }
}

/// Restore the window and take the foreground (a tap of Alt lets a background program do that).
pub fn bring_back(hwnd: isize) {
    if hwnd == 0 {
        return;
    }
    unsafe {
        ShowWindow(hwnd, 9); // SW_RESTORE
        keybd_event(0x12, 0, 0, 0);
        keybd_event(0x12, 0, 2, 0);
        SetForegroundWindow(hwnd);
    }
}

/// Hide or show Windows' taskbar, on every screen (Shell_TrayWnd, Shell_SecondaryTrayWnd): hidden while
/// a console runs over the desktop in full screen, which otherwise brings the taskbar up over it.
pub fn taskbar(show: bool) {
    extern "system" fn each(h: Handle, l: isize) -> i32 {
        let mut buf = [0u16; 64];
        let n = unsafe { GetClassNameW(h, buf.as_mut_ptr(), buf.len() as i32) };
        let class = String::from_utf16_lossy(&buf[..n.max(0) as usize]);
        if class == "Shell_TrayWnd" || class == "Shell_SecondaryTrayWnd" {
            unsafe { ShowWindow(h, if l != 0 { 5 } else { 0 }) }; // SW_SHOW / SW_HIDE
        }
        1
    }
    unsafe { EnumWindows(each, show as isize) };
}

pub fn today() -> String {
    let mut st = SystemTime::default();
    unsafe { GetLocalTime(&mut st) };
    format!("{:04}-{:02}-{:02}", st.year, st.month, st.day)
}

/// The local date and time, "2026-12-16 12:30".
/// The local time with seconds (the kit's play log)
pub fn now_secs() -> String {
    let mut st = SystemTime::default();
    unsafe { GetLocalTime(&mut st) };
    format!("{:04}-{:02}-{:02} {:02}:{:02}:{:02}", st.year, st.month, st.day, st.hour, st.minute, st.second)
}

pub fn now() -> String {
    let mut st = SystemTime::default();
    unsafe { GetLocalTime(&mut st) };
    format!("{:04}-{:02}-{:02} {:02}:{:02}", st.year, st.month, st.day, st.hour, st.minute)
}
