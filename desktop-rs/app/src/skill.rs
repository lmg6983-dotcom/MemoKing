// AI 비서에 연결 (설정 › AI 비서에 연결): 화면(app/js/core/ai-skill.js)이 만든 스킬 파일을 정해진 곳에만 쓴다
//   Claude Code: ~/.claude/skills/memoking/SKILL.md · Gemini CLI: ~/.gemini/extensions/memoking/ · Claude 앱: 다운로드/memoking-skill.zip (탐색기로 보여 줌)
//   Gemini 웹은 글 복사라 여기 오지 않는다
use crate::memos::{arg_bytes, arg_str};
use memoking_core::vault::write_atomic;
use serde_json::Value;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

pub fn handle(app: &AppHandle, _label: &str, channel: &str, args: &[Value]) -> Option<Result<Value, String>> {
    (channel == "skill:install").then(|| install(app, &arg_str(args, 0), args.get(1).unwrap_or(&Value::Null), arg_bytes(args, 2)).map(|p| p.to_string_lossy().into_owned().into()))
}

/// 설치한 곳(폴더 또는 ZIP 파일)을 돌려준다
fn install(app: &AppHandle, target: &str, files: &Value, zip: Option<Vec<u8>>) -> Result<PathBuf, String> {
    let home = || app.path().home_dir().map_err(|_| "사용자 폴더를 찾지 못했어요".to_string());
    match target {
        "claude-code" => write_files(&home()?.join(".claude").join("skills").join("memoking"), files),
        "gemini-cli" => write_files(&home()?.join(".gemini").join("extensions").join("memoking"), files),
        "claude-app" => {
            let zip = zip.ok_or("스킬 파일을 만들지 못했어요")?;
            let dir = app.path().download_dir().map_err(|_| "다운로드 폴더를 찾지 못했어요".to_string())?;
            let file = dir.join("memoking-skill.zip");
            write_atomic(&file, &zip).map_err(|e| format!("스킬 파일을 저장하지 못했어요: {e}"))?;
            let _ = tauri_plugin_opener::reveal_item_in_dir(&file);
            Ok(file)
        }
        _ => Err(format!("모르는 대상이에요: {target}")),
    }
}

/// [{ path, text }] 를 dir 바로 아래에 — 이름은 파일 이름 하나만 (다른 폴더로 새지 않게)
fn write_files(dir: &Path, files: &Value) -> Result<PathBuf, String> {
    let list = files.as_array().filter(|l| !l.is_empty()).ok_or("스킬 파일이 비었어요")?;
    std::fs::create_dir_all(dir).map_err(|e| format!("{} 폴더를 만들지 못했어요: {e}", dir.display()))?;
    for f in list {
        let name = f["path"].as_str().unwrap_or_default();
        if !safe_name(name) {
            return Err(format!("쓸 수 없는 파일 이름이에요: {name}"));
        }
        write_atomic(&dir.join(name), f["text"].as_str().unwrap_or_default().as_bytes()).map_err(|e| format!("{} 에 쓰지 못했어요: {e}", dir.display()))?;
    }
    Ok(dir.to_path_buf())
}

fn safe_name(name: &str) -> bool {
    !name.is_empty() && name != "." && name != ".." && name.chars().all(|c| c.is_ascii_alphanumeric() || "._-".contains(c))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_stay_in_folder() {
        assert!(safe_name("SKILL.md") && safe_name("gemini-extension.json"));
        for bad in ["", "..", "../x", "a/b", "a\\b", "C:x"] {
            assert!(!safe_name(bad), "{bad}");
        }
    }
}
