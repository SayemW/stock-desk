#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let url: tauri::Url = std::env::var("DESK_URL")?.parse()?;
            assert_eq!(url.scheme(), "http");
            assert_eq!(url.host_str(), Some("127.0.0.1"));
            tauri::WebviewWindowBuilder::new(app, "main", tauri::WebviewUrl::External(url))
                .inner_size(1440., 900.)
                .title("Desk Trial")
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("desktop trial");
}
