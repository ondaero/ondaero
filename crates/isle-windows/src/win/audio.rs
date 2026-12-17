// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 zickrian

// IPolicyConfig's methods keep Windows' names.
#![allow(non_snake_case)]

use windows::Win32::Foundation::PROPERTYKEY;
use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
use windows::Win32::Media::Audio::{
    DEVICE_STATE_ACTIVE, ERole, IMMDevice, IMMDeviceEnumerator, MMDeviceEnumerator,
    eCommunications, eConsole, eMultimedia, eRender,
};
use windows::Win32::System::Com::{CLSCTX_ALL, CoCreateInstance, CoTaskMemFree, STGM_READ};
use windows::core::{GUID, HRESULT, IUnknown, Interface, PCWSTR, interface};

/// An output, as the page lists it: its id (Windows' endpoint id), its name and what it is on ("Speakers",
/// "Realtek(R) Audio"), whether it is the default, and whether it is worn (headphones or a headset: their icon).
#[derive(Debug, Clone, PartialEq)]
pub struct Output {
    pub id: String,
    pub name: String,
    pub detail: String,
    pub active: bool,
    pub worn: bool,
}

/// The default output's volume (0 to 1) and whether it is muted; none without an output.
#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct Volume {
    pub level: f64,
    pub muted: bool,
}

/// PKEY_Device_DeviceDesc ("Speakers"), PKEY_DeviceInterface_FriendlyName ("Realtek(R) Audio"),
/// PKEY_AudioEndpoint_FormFactor (Headphones 3, Headset 5).
const DEVICE_DESCRIPTION: PROPERTYKEY = PROPERTYKEY {
    fmtid: GUID::from_u128(0xa45c254e_df1c_4efd_8020_67d146a850e0),
    pid: 2,
};
const INTERFACE_NAME: PROPERTYKEY = PROPERTYKEY {
    fmtid: GUID::from_u128(0x026e516e_b814_414b_83cd_856d6fef4822),
    pid: 2,
};
const FORM_FACTOR: PROPERTYKEY = PROPERTYKEY {
    fmtid: GUID::from_u128(0x1da5d803_d492_4edd_8c23_e0c0ffee7f0e),
    pid: 0,
};

/// Windows' policy configuration client (CPolicyConfigClient), and the one call of it Isle makes.
const POLICY_CONFIG_CLIENT: GUID = GUID::from_u128(0x870af99c_171d_4f9e_af0d_e63df40c2bc9);

// Its methods in Windows' order (the table of them must match), named as Windows names them; only
// SetDefaultEndpoint is called.
#[interface("f8679f50-850a-41cf-9c72-430f290290c8")]
unsafe trait IPolicyConfig: IUnknown {
    fn GetMixFormat(&self, device: PCWSTR, format: *mut *mut core::ffi::c_void) -> HRESULT;
    fn GetDeviceFormat(
        &self,
        device: PCWSTR,
        default: i32,
        format: *mut *mut core::ffi::c_void,
    ) -> HRESULT;
    fn ResetDeviceFormat(&self, device: PCWSTR) -> HRESULT;
    fn SetDeviceFormat(
        &self,
        device: PCWSTR,
        endpoint: *mut core::ffi::c_void,
        mix: *mut core::ffi::c_void,
    ) -> HRESULT;
    fn GetProcessingPeriod(
        &self,
        device: PCWSTR,
        default: i32,
        period: *mut i64,
        minimum: *mut i64,
    ) -> HRESULT;
    fn SetProcessingPeriod(&self, device: PCWSTR, period: *mut i64) -> HRESULT;
    fn GetShareMode(&self, device: PCWSTR, mode: *mut core::ffi::c_void) -> HRESULT;
    fn SetShareMode(&self, device: PCWSTR, mode: *mut core::ffi::c_void) -> HRESULT;
    fn GetPropertyValue(
        &self,
        device: PCWSTR,
        store: i32,
        key: *const PROPERTYKEY,
        value: *mut core::ffi::c_void,
    ) -> HRESULT;
    fn SetPropertyValue(
        &self,
        device: PCWSTR,
        store: i32,
        key: *const PROPERTYKEY,
        value: *mut core::ffi::c_void,
    ) -> HRESULT;
    fn SetDefaultEndpoint(&self, device: PCWSTR, role: ERole) -> HRESULT;
    fn SetEndpointVisibility(&self, device: PCWSTR, visible: i32) -> HRESULT;
}

fn enumerator() -> Option<IMMDeviceEnumerator> {
    unsafe { CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL) }.ok()
}

fn id_of(device: &IMMDevice) -> Option<String> {
    unsafe {
        let id = device.GetId().ok()?;
        let text = id.to_string().ok();
        CoTaskMemFree(Some(id.0.cast()));
        text
    }
}

fn text_of(device: &IMMDevice, key: &PROPERTYKEY) -> String {
    unsafe {
        device
            .OpenPropertyStore(STGM_READ)
            .and_then(|store| store.GetValue(key))
    }
    .map(|value| value.to_string())
    .unwrap_or_default()
}

/// The outputs Windows has on now, the default first marked; none where it can't say.
pub fn outputs() -> Vec<Output> {
    let Some(enumerator) = enumerator() else {
        return Vec::new();
    };
    let default = unsafe { enumerator.GetDefaultAudioEndpoint(eRender, eConsole) }
        .ok()
        .and_then(|device| id_of(&device));
    let Ok(list) = (unsafe { enumerator.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE) }) else {
        return Vec::new();
    };
    let count = unsafe { list.GetCount() }.unwrap_or(0);
    (0..count)
        .filter_map(|index| {
            let device = unsafe { list.Item(index) }.ok()?;
            let id = id_of(&device)?;
            let name = text_of(&device, &DEVICE_DESCRIPTION);
            let detail = text_of(&device, &INTERFACE_NAME);
            let form = unsafe {
                device
                    .OpenPropertyStore(STGM_READ)
                    .and_then(|store| store.GetValue(&FORM_FACTOR))
            }
            .ok()
            .and_then(|value| u32::try_from(&value).ok());
            Some(Output {
                active: default.as_deref() == Some(id.as_str()),
                worn: matches!(form, Some(3 | 5)),
                name: if name.is_empty() {
                    detail.clone()
                } else {
                    name
                },
                detail,
                id,
            })
        })
        .collect()
}

fn default_volume() -> Option<IAudioEndpointVolume> {
    let device = unsafe { enumerator()?.GetDefaultAudioEndpoint(eRender, eConsole) }.ok()?;
    unsafe { device.Activate(CLSCTX_ALL, None) }.ok()
}

/// The default output's volume and mute now.
pub fn volume() -> Option<Volume> {
    let volume = default_volume()?;
    unsafe {
        Some(Volume {
            level: f64::from(volume.GetMasterVolumeLevelScalar().ok()?),
            muted: volume.GetMute().ok()?.as_bool(),
        })
    }
}

/// The default output's volume set (0 to 1); a muted one is heard again, as a slider moved on GNOME's does.
pub fn set_level(level: f64) {
    if let Some(volume) = default_volume() {
        unsafe {
            let _ =
                volume.SetMasterVolumeLevelScalar(level.clamp(0.0, 1.0) as f32, std::ptr::null());
            if level > 0.0 {
                let _ = volume.SetMute(false, std::ptr::null());
            }
        }
    }
}

/// The default output muted, or heard again.
pub fn set_muted(muted: bool) {
    if let Some(volume) = default_volume() {
        unsafe {
            let _ = volume.SetMute(muted, std::ptr::null());
        }
    }
}

/// `id` made the default output, for everything (music, the system's sounds, calls), as Windows' Sound settings make
/// it; whether Windows did.
pub fn activate(id: &str) -> bool {
    let Ok(policy) =
        (unsafe { CoCreateInstance::<_, IUnknown>(&POLICY_CONFIG_CLIENT, None, CLSCTX_ALL) })
    else {
        return false;
    };
    let Ok(policy) = policy.cast::<IPolicyConfig>() else {
        return false;
    };
    let id = windows::core::HSTRING::from(id);
    [eConsole, eMultimedia, eCommunications]
        .into_iter()
        .all(|role| unsafe { policy.SetDefaultEndpoint(PCWSTR(id.as_ptr()), role) }.is_ok())
}

/// An app's own volume, as Windows' Volume mixer shows it: its sessions on the default output, by program.
#[derive(Debug, Clone, PartialEq)]
pub struct AppVolume {
    /// Its program's file ("chrome.exe"), lower case; "system" for the system's sounds.
    pub key: String,
    pub name: String,
    pub level: f64,
    pub muted: bool,
    /// Its program's icon, as the Start menu shows it.
    pub icon: Option<std::sync::Arc<super::call::Icon>>,
}

/// Each session on the default output with its volume and process id (0 for the system's sounds).
fn sessions() -> Vec<(u32, bool, windows::Win32::Media::Audio::ISimpleAudioVolume)> {
    use windows::Win32::Media::Audio::{
        AudioSessionStateExpired, IAudioSessionControl2, IAudioSessionManager2, ISimpleAudioVolume,
    };
    let Some(enumerator) = enumerator() else {
        return Vec::new();
    };
    let Ok(device) = (unsafe { enumerator.GetDefaultAudioEndpoint(eRender, eConsole) }) else {
        return Vec::new();
    };
    let Ok(manager) = (unsafe { device.Activate::<IAudioSessionManager2>(CLSCTX_ALL, None) }) else {
        return Vec::new();
    };
    let Ok(list) = (unsafe { manager.GetSessionEnumerator() }) else {
        return Vec::new();
    };
    let count = unsafe { list.GetCount() }.unwrap_or(0);
    let mut out = Vec::new();
    for index in 0..count {
        let Ok(control) = (unsafe { list.GetSession(index) }) else {
            continue;
        };
        if unsafe { control.GetState() }.is_ok_and(|state| state == AudioSessionStateExpired) {
            continue;
        }
        let Ok(control2) = control.cast::<IAudioSessionControl2>() else {
            continue;
        };
        let system = unsafe { control2.IsSystemSoundsSession() } == windows::Win32::Foundation::S_OK;
        let pid = unsafe { control2.GetProcessId() }.unwrap_or(0);
        let Ok(volume) = control.cast::<ISimpleAudioVolume>() else {
            continue;
        };
        out.push((if system { 0 } else { pid }, system, volume));
    }
    out
}

type Program = (String, String, Option<std::sync::Arc<super::call::Icon>>);

fn program_of(pid: u32, system: bool) -> Option<(String, String)> {
    program(pid, system).map(|(key, name, _)| (key, name))
}

fn program(pid: u32, system: bool) -> Option<Program> {
    if system {
        return Some(("system".to_owned(), "Системные звуки".to_owned(), None));
    }
    thread_local! {
        static NAMES: std::cell::RefCell<std::collections::HashMap<u32, Option<Program>>> =
            std::cell::RefCell::default();
    }
    if let Some(known) = NAMES.with(|names| names.borrow().get(&pid).cloned()) {
        return known;
    }
    let found = program_named(pid);
    NAMES.with(|names| {
        let mut names = names.borrow_mut();
        if names.len() > 256 {
            names.clear();
        }
        names.insert(pid, found.clone());
    });
    found
}

/// A process's program file (lower case) and its name, read from the file.
fn program_named(pid: u32) -> Option<Program> {
    let path = super::call::path_of(pid)?;
    let file = path.rsplit(['\\', '/']).next().unwrap_or(&path).to_lowercase();
    let name = super::call::description(&path).unwrap_or_else(|| {
        let stem = file.trim_end_matches(".exe");
        let mut chars = stem.chars();
        chars.next().map_or_else(String::new, |c| c.to_uppercase().chain(chars).collect())
    });
    let icon = super::call::icon_of(&path, u64::from(pid)).map(std::sync::Arc::new);
    Some((file, name, icon))
}

/// The apps playing on the default output (or that did since they started), each once, the system's sounds last.
pub fn app_volumes() -> Vec<AppVolume> {
    let mut apps: Vec<AppVolume> = Vec::new();
    for (pid, system, volume) in sessions() {
        let Some((key, name, icon)) = program(pid, system) else {
            continue;
        };
        if apps.iter().any(|app| app.key == key) {
            continue;
        }
        let (level, muted) = unsafe {
            (
                volume.GetMasterVolume().map_or(1.0, f64::from),
                volume.GetMute().is_ok_and(|m| m.as_bool()),
            )
        };
        apps.push(AppVolume { key, name, level, muted, icon });
    }
    apps.sort_by_key(|app| app.key == "system");
    apps
}

/// Every session of the app `key` set to `level` (0 to 1), heard again if it was muted.
pub fn set_app_level(key: &str, level: f64) {
    for (pid, system, volume) in sessions() {
        if program_of(pid, system).is_some_and(|(k, _)| k == key) {
            unsafe {
                let _ = volume.SetMasterVolume(level.clamp(0.0, 1.0) as f32, std::ptr::null());
                if level > 0.0 {
                    let _ = volume.SetMute(false, std::ptr::null());
                }
            }
        }
    }
}

/// Every session of the app `key` muted, or heard again.
pub fn set_app_muted(key: &str, muted: bool) {
    for (pid, system, volume) in sessions() {
        if program_of(pid, system).is_some_and(|(k, _)| k == key) {
            unsafe {
                let _ = volume.SetMute(muted, std::ptr::null());
            }
        }
    }
}

