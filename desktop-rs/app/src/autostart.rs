// PC를 켜면 메모킹도 함께 켜기 — HKCU 의 ...\CurrentVersion\Run 에 "MemoKing" 값을 직접 쓴다 (MagicKey autostart.rs 와 같은 방식).
//   전에 쓰던 tauri-plugin-autostart 는 exe 경로를 따옴표 없이 써서, 사용자 폴더 이름에 빈칸이 있으면 Windows 가 켜지 못했다.
//   새 설치 파일을 손으로 깔면서 "먼저 지우기"를 고르면 지우개(Tauri NSIS)가 이 값을 지우기도 했다.
//   그래서 켠 것을 설정(autoStartOn)에도 적어 두고, 켤 때마다 값이 없거나 다른 exe 를 가리키면 다시 쓴다 (files.rs keep_auto_start).
//   값은 installer-hooks.nsh 가 쓰는 것과 같다: "<exe>" --hidden
//   작업 관리자 › 시작 앱에서 끈 것(StartupApproved)은 존중한다: 체크만 풀려 보이고, 다시 체크하면 그때 켠다.

#[cfg(windows)]
mod reg {
    use windows_registry::{Type, CURRENT_USER};
    const NAME: &str = "MemoKing";
    const RUN: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
    const APPROVED: &str = r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run";
    /// 작업 관리자가 "사용"으로 적는 값 (02 + 0 열한 개)
    const ENABLED: [u8; 12] = [2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];

    pub fn get() -> Option<String> {
        CURRENT_USER.open(RUN).and_then(|k| k.get_string(NAME)).ok()
    }

    /// 작업 관리자 › 시작 앱에서 끄지 않았나 — 끄면 끈 때(시각)가 뒤 8바이트에 적힌다
    pub fn approved() -> bool {
        match CURRENT_USER.open(APPROVED).and_then(|k| k.get_value(NAME)) {
            Ok(v) => v.len() < 8 || v[v.len() - 8..].iter().all(|b| *b == 0),
            Err(_) => true, // 값이 없으면 Windows 는 켠 것으로 본다
        }
    }

    pub fn set(cmd: &str) -> windows_registry::Result<()> {
        CURRENT_USER.create(RUN)?.set_string(NAME, cmd)
    }

    pub fn approve() -> windows_registry::Result<()> {
        CURRENT_USER.create(APPROVED)?.set_bytes(NAME, Type::Bytes, &ENABLED)
    }

    pub fn remove() -> windows_registry::Result<()> {
        match CURRENT_USER.options().write().open(RUN).and_then(|k| k.remove_value(NAME)) {
            Err(e) if e.code().0 == 0x8007_0002_u32 as i32 => Ok(()), // 이미 없음 (ERROR_FILE_NOT_FOUND)
            r => r,
        }
    }
}

#[cfg(windows)]
/// Run 에 적을 명령 — 빈칸이 있는 경로도 되게 따옴표로, 로그인 때는 창 없이 알림 영역에서 (Electron LOGIN_ARGS)
fn command() -> Option<String> {
    std::env::current_exe().ok().map(|p| format!("\"{}\" --hidden", p.display()))
}

/// Run 에 있고 작업 관리자에서 끄지 않았나
pub fn is_on() -> bool {
    #[cfg(windows)]
    return reg::get().is_some() && reg::approved();
    #[cfg(not(windows))]
    false
}

pub fn set(on: bool) -> Result<(), String> {
    #[cfg(windows)]
    {
        if on {
            let cmd = command().ok_or("메모킹 exe 자리를 모르겠어요")?;
            reg::set(&cmd).and_then(|_| reg::approve()).map_err(|e| e.to_string())
        } else {
            reg::remove().map_err(|e| e.to_string())
        }
    }
    #[cfg(not(windows))]
    {
        let _ = on;
        Err("Windows 에서만 돼요".into())
    }
}

/// 켤 때마다: 켜 두었거나(want) 값이 이미 있으면, 없거나 다른 exe 를 가리키는 값을 다시 쓴다 — 켜져 있는 것으로 보면 true
pub fn keep(want: bool) -> bool {
    #[cfg(windows)]
    {
        let now = reg::get();
        if !want && now.is_none() {
            return false;
        }
        let Some(cmd) = command() else { return now.is_some() };
        now.as_deref() == Some(cmd.as_str()) || reg::set(&cmd).is_ok()
    }
    #[cfg(not(windows))]
    {
        let _ = want;
        false
    }
}
