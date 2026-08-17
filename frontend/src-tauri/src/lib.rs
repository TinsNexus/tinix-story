use std::env;
use std::fs;
use std::path::PathBuf;

/// Đường dẫn file API token, khớp với logic trong core/api_auth.py:
///   1. TINIX_API_TOKEN_FILE
///   2. ~/.tinix-story/api_token
fn token_file_path() -> Option<PathBuf> {
    if let Ok(custom) = env::var("TINIX_API_TOKEN_FILE") {
        let trimmed = custom.trim();
        if !trimmed.is_empty() {
            return Some(PathBuf::from(trimmed));
        }
    }

    // Tauri chạy trên cả 3 nền tảng: HOME cho macOS/Linux, USERPROFILE cho Windows.
    let home = env::var("HOME")
        .or_else(|_| env::var("USERPROFILE"))
        .ok()?;
    Some(PathBuf::from(home).join(".tinix-story").join("api_token"))
}

/// Trả về API token để frontend gắn vào header Authorization.
///
/// Token chỉ đi từ tiến trình Tauri sang webview của chính nó, không bao giờ
/// nằm trong bundle tĩnh.
#[tauri::command]
fn get_api_token() -> Result<String, String> {
    // Biến môi trường được ưu tiên, giống phía Python.
    if let Ok(token) = env::var("TINIX_API_TOKEN") {
        let trimmed = token.trim();
        if !trimmed.is_empty() {
            return Ok(trimmed.to_string());
        }
    }

    let path = token_file_path().ok_or_else(|| {
        "Không xác định được thư mục home để tìm file API token".to_string()
    })?;

    let contents = fs::read_to_string(&path).map_err(|e| {
        format!(
            "Không đọc được API token tại {}: {}. Hãy khởi động backend trước.",
            path.display(),
            e
        )
    })?;

    let token = contents.trim();
    if token.is_empty() {
        return Err(format!("File API token rỗng: {}", path.display()));
    }
    Ok(token.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .setup(|app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      Ok(())
    })
    .invoke_handler(tauri::generate_handler![get_api_token])
    .run(tauri::generate_context!())
    .expect("error while running tauri application");
}
