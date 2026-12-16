use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};

use tauri::{
    menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    utils::config::BackgroundThrottlingPolicy,
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalRect, PhysicalSize, WebviewUrl,
    WebviewWindow, WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};

const MAIN_WINDOW_LABEL: &str = "main";
const BALL_WINDOW_LABEL: &str = "ball";
const TRAY_ID: &str = "mindmap-tray";
const MENU_OPEN: &str = "open";
const MENU_SHOW_BALL: &str = "show-ball";
const MENU_AUTOSTART: &str = "autostart";
const MENU_QUIT: &str = "quit";
const AUTOSTART_ARG: &str = "--autostart";
const MAIN_VISIBILITY_EVENT: &str = "main-window-visibility";
const BALL_VISIBILITY_EVENT: &str = "ball-visibility-preference";
const BALL_VISIBILITY_PREF_FILE: &str = "ball-visibility";
const BALL_VISIBILITY_ENABLED_TEXT: &str = "enabled";
const BALL_VISIBILITY_HIDDEN_TEXT: &str = "hidden";
const BALL_SIZE: f64 = 64.0;
const BALL_SCREEN_MARGIN: f64 = 16.0;

static IS_QUITTING: AtomicBool = AtomicBool::new(false);
static INITIAL_CENTER_PENDING: AtomicBool = AtomicBool::new(false);
static BALL_VISIBILITY_ENABLED: AtomicBool = AtomicBool::new(true);

fn is_autostart_launch() -> bool {
    std::env::args_os().any(|arg| arg.to_str() == Some(AUTOSTART_ARG))
}

/// Computes a top-left outer-window position that centers the window inside the
/// monitor work area, working entirely in physical pixels so mixed-DPI displays
/// do not skew the result. Windows larger than the work area align to its origin.
fn centered_window_position(
    work_area: &PhysicalRect<i32, u32>,
    outer_size: PhysicalSize<u32>,
) -> PhysicalPosition<i32> {
    let dx = ((work_area.size.width as i64 - outer_size.width as i64).max(0) / 2) as i32;
    let dy = ((work_area.size.height as i64 - outer_size.height as i64).max(0) / 2) as i32;
    PhysicalPosition::new(
        work_area.position.x.saturating_add(dx),
        work_area.position.y.saturating_add(dy),
    )
}

/// Explicitly centers the main window on the monitor containing the cursor
/// (falling back to the current/primary monitor). Applying the computed
/// physical position after creation keeps centering independent of config
/// timing and DPI conversion for both normal and hidden-start launches.
fn center_main_window(window: &WebviewWindow) {
    let monitor = window
        .cursor_position()
        .ok()
        .and_then(|cursor| window.monitor_from_point(cursor.x, cursor.y).ok().flatten())
        .or_else(|| window.current_monitor().ok().flatten())
        .or_else(|| window.primary_monitor().ok().flatten());

    let Some(monitor) = monitor else {
        return;
    };
    let Ok(outer_size) = window.outer_size() else {
        return;
    };

    let position = centered_window_position(monitor.work_area(), outer_size);
    let _ = window.set_position(position);
}

fn center_main_window_on_first_reveal(window: &WebviewWindow) {
    if INITIAL_CENTER_PENDING.swap(false, Ordering::SeqCst) {
        center_main_window(window);
    }
}

fn reveal_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        center_main_window_on_first_reveal(&window);
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
        let _ = app.emit(MAIN_VISIBILITY_EVENT, true);
    }
}

fn create_main_window(app: &AppHandle, start_hidden: bool) -> tauri::Result<WebviewWindow> {
    let config = app
        .config()
        .app
        .windows
        .iter()
        .find(|window| window.label.as_str() == MAIN_WINDOW_LABEL)
        .cloned()
        .ok_or(tauri::Error::WindowNotFound)?;

    // Create hidden so the first visible frame is already at the centered
    // position (no top-left flash). Normal launches are shown immediately after
    // centering; autostart launches stay hidden and are centered again before
    // their first reveal so they never steal focus at login.
    let window = WebviewWindowBuilder::from_config(app, &config)?
        .center()
        .visible(false)
        .background_throttling(BackgroundThrottlingPolicy::Disabled)
        .build()?;
    center_main_window(&window);

    if start_hidden {
        INITIAL_CENTER_PENDING.store(true, Ordering::SeqCst);
    } else {
        if let Err(error) = window.show() {
            eprintln!("failed to show main window: {error}");
        }
        if let Err(error) = window.set_focus() {
            eprintln!("failed to focus main window: {error}");
        }
    }

    Ok(window)
}

fn attach_main_close_handler(app: &AppHandle, main: &WebviewWindow) {
    let app_handle = app.clone();
    main.on_window_event(move |event| {
        if let WindowEvent::CloseRequested { api, .. } = event {
            if IS_QUITTING.load(Ordering::SeqCst) {
                return;
            }
            api.prevent_close();
            if let Some(main_window) = app_handle.get_webview_window(MAIN_WINDOW_LABEL) {
                let _ = main_window.hide();
            }
            let _ = app_handle.emit(MAIN_VISIBILITY_EVENT, false);
        }
    });
}

fn attach_ball_close_handler(ball: &WebviewWindow) {
    ball.on_window_event(|event| {
        if let WindowEvent::CloseRequested { api, .. } = event {
            if !IS_QUITTING.load(Ordering::SeqCst) {
                // Keep the reusable ball window alive; only tray Quit destroys it.
                api.prevent_close();
            }
        }
    });
}

fn create_ball_window(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    let ball = WebviewWindowBuilder::new(
        app,
        BALL_WINDOW_LABEL,
        WebviewUrl::App("index.html?window=ball".into()),
    )
    .title("MindMap 悬浮球")
    .inner_size(BALL_SIZE, BALL_SIZE)
    .transparent(true)
    .decorations(false)
    .always_on_top(true)
    .skip_taskbar(true)
    .resizable(false)
    .shadow(false)
    .visible(false)
    .focused(false)
    .background_throttling(BackgroundThrottlingPolicy::Disabled)
    .build()?;

    position_ball_on_primary_monitor(app, &ball);
    attach_ball_close_handler(&ball);

    Ok(ball)
}

fn position_ball_on_primary_monitor(app: &AppHandle, ball: &WebviewWindow) {
    let Ok(Some(monitor)) = app.primary_monitor() else {
        return;
    };

    let scale = monitor.scale_factor();
    let ball_size = (BALL_SIZE * scale).round() as i32;
    let margin = (BALL_SCREEN_MARGIN * scale).round() as i32;
    let monitor_position = monitor.position();
    let monitor_size = monitor.size();

    let x = monitor_position.x + monitor_size.width as i32 - ball_size - margin;
    let y = monitor_position.y + (monitor_size.height as i32 - ball_size) / 2;

    let _ = ball.set_position(PhysicalPosition::new(x, y));
}

fn init_autostart_default(app: &AppHandle) {
    if cfg!(debug_assertions) {
        // Do not register the debug/dev executable for login startup during development.
        return;
    }

    let marker_path = app
        .path()
        .app_config_dir()
        .ok()
        .map(|dir| dir.join("autostart-initialized"));
    if marker_path.as_ref().is_some_and(|path| path.exists()) {
        return;
    }

    let autolaunch = app.autolaunch();
    if autolaunch.is_enabled().unwrap_or(false) {
        write_autostart_marker(marker_path.as_deref());
        return;
    }

    match autolaunch.enable() {
        Ok(()) => write_autostart_marker(marker_path.as_deref()),
        Err(error) => eprintln!("failed to enable autostart by default: {error}"),
    }
}

fn write_autostart_marker(marker_path: Option<&std::path::Path>) {
    let Some(marker_path) = marker_path else {
        return;
    };
    if let Some(parent) = marker_path.parent() {
        if let Err(error) = std::fs::create_dir_all(parent) {
            eprintln!("failed to create config directory for autostart marker: {error}");
            return;
        }
    }
    if let Err(error) = std::fs::write(marker_path, "1") {
        eprintln!("failed to write autostart marker: {error}");
    }
}

fn parse_ball_visibility_preference(contents: &str) -> bool {
    !matches!(
        contents.trim().to_ascii_lowercase().as_str(),
        BALL_VISIBILITY_HIDDEN_TEXT | "0" | "false"
    )
}

fn read_ball_visibility_preference(config_dir: Option<&Path>) -> bool {
    let Some(dir) = config_dir else {
        return true;
    };
    match std::fs::read_to_string(dir.join(BALL_VISIBILITY_PREF_FILE)) {
        Ok(contents) => parse_ball_visibility_preference(&contents),
        Err(_) => true,
    }
}

fn write_ball_visibility_preference(
    config_dir: Option<&Path>,
    enabled: bool,
) -> Result<(), String> {
    let dir = config_dir.ok_or_else(|| "config directory unavailable".to_string())?;
    std::fs::create_dir_all(dir).map_err(|error| error.to_string())?;
    let contents = if enabled {
        BALL_VISIBILITY_ENABLED_TEXT
    } else {
        BALL_VISIBILITY_HIDDEN_TEXT
    };
    std::fs::write(dir.join(BALL_VISIBILITY_PREF_FILE), contents).map_err(|error| error.to_string())
}

/// A manual tray preference to hide the ball overrides auto-visibility show
/// requests. Hide requests always pass through so stale windows can be hidden.
fn effective_ball_visibility(requested: bool, preference_enabled: bool) -> bool {
    requested && preference_enabled
}

fn hide_ball_window<R: tauri::Runtime>(app: &AppHandle<R>) {
    if let Some(ball) = app.get_webview_window(BALL_WINDOW_LABEL) {
        if let Err(error) = set_ball_window_visible(&ball, false) {
            eprintln!("failed to hide ball window: {error}");
        }
    }
}

fn toggle_ball_visibility<R: tauri::Runtime>(app: &AppHandle<R>, menu_item: &CheckMenuItem<R>) {
    let enabled = !BALL_VISIBILITY_ENABLED.load(Ordering::SeqCst);
    BALL_VISIBILITY_ENABLED.store(enabled, Ordering::SeqCst);

    let config_dir = app.path().app_config_dir().ok();
    if let Err(error) = write_ball_visibility_preference(config_dir.as_deref(), enabled) {
        eprintln!("failed to persist ball visibility preference: {error}");
    }

    if !enabled {
        // Hide immediately without waiting for the main window webview.
        hide_ball_window(app);
    }

    let _ = menu_item.set_checked(enabled);
    // Re-enabling only restores the automatic rules; the main window bridge
    // recomputes shouldShowBall and calls set_ball_visible, so the ball never
    // appears while the main window is focused.
    let _ = app.emit(BALL_VISIBILITY_EVENT, enabled);
}

fn toggle_autostart<R: tauri::Runtime>(app: &AppHandle<R>, menu_item: &CheckMenuItem<R>) {
    let autolaunch = app.autolaunch();
    let was_enabled = autolaunch.is_enabled().unwrap_or(false);
    let result = if was_enabled {
        autolaunch.disable()
    } else {
        autolaunch.enable()
    };

    match result {
        Ok(()) => {
            let enabled = autolaunch.is_enabled().unwrap_or(!was_enabled);
            let _ = menu_item.set_checked(enabled);
        }
        Err(error) => {
            eprintln!("failed to toggle autostart: {error}");
            let _ = menu_item.set_checked(was_enabled);
        }
    }
}

fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let autostart_enabled = app.autolaunch().is_enabled().unwrap_or(false);
    let ball_visibility_enabled = BALL_VISIBILITY_ENABLED.load(Ordering::SeqCst);

    let open_item = MenuItem::with_id(app, MENU_OPEN, "打开 MindMap", true, None::<&str>)?;
    let show_ball_item = CheckMenuItem::with_id(
        app,
        MENU_SHOW_BALL,
        "显示悬浮球",
        true,
        ball_visibility_enabled,
        None::<&str>,
    )?;
    let autostart_item = CheckMenuItem::with_id(
        app,
        MENU_AUTOSTART,
        "开机自启",
        true,
        autostart_enabled,
        None::<&str>,
    )?;
    let separator = PredefinedMenuItem::separator(app)?;
    let quit_separator = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, MENU_QUIT, "退出", true, None::<&str>)?;
    let menu = Menu::with_items(
        app,
        &[
            &open_item,
            &separator,
            &show_ball_item,
            &autostart_item,
            &quit_separator,
            &quit_item,
        ],
    )?;

    let show_ball_menu_item = show_ball_item.clone();
    let autostart_menu_item = autostart_item.clone();

    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip("MindMap")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(move |app, event| match event.id().as_ref() {
            MENU_OPEN => reveal_main_window(app),
            MENU_SHOW_BALL => toggle_ball_visibility(app, &show_ball_menu_item),
            MENU_AUTOSTART => toggle_autostart(app, &autostart_menu_item),
            MENU_QUIT => {
                IS_QUITTING.store(true, Ordering::SeqCst);
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| match event {
            TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            }
            | TrayIconEvent::DoubleClick {
                button: MouseButton::Left,
                ..
            } => reveal_main_window(tray.app_handle()),
            _ => {}
        });

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }

    builder.build(app)?;
    Ok(())
}

#[cfg(windows)]
fn set_ball_window_visible<R: tauri::Runtime>(
    ball: &WebviewWindow<R>,
    visible: bool,
) -> Result<(), String> {
    use windows_sys::Win32::UI::WindowsAndMessaging::{ShowWindow, SW_HIDE, SW_SHOWNOACTIVATE};

    let hwnd = ball.hwnd().map_err(|error| error.to_string())?;
    let command = if visible { SW_SHOWNOACTIVATE } else { SW_HIDE };
    // Tauri/tao's show() uses ShowWindow(SW_SHOW), which activates the window.
    // The floating ball must appear without stealing focus from the foreground app.
    // flags stay false in tao's WindowState, so hiding must also go through ShowWindow.
    unsafe {
        ShowWindow(hwnd.0, command);
    }
    Ok(())
}

#[cfg(not(windows))]
fn set_ball_window_visible<R: tauri::Runtime>(
    ball: &WebviewWindow<R>,
    visible: bool,
) -> Result<(), String> {
    let result = if visible { ball.show() } else { ball.hide() };
    result.map_err(|error| error.to_string())
}

#[tauri::command]
fn set_ball_visible(app: AppHandle, visible: bool) -> Result<(), String> {
    let ball = app
        .get_webview_window(BALL_WINDOW_LABEL)
        .ok_or_else(|| "ball window not found".to_string())?;

    let visible = effective_ball_visibility(
        visible,
        BALL_VISIBILITY_ENABLED.load(Ordering::SeqCst),
    );
    set_ball_window_visible(&ball, visible)
}

#[tauri::command]
fn is_ball_visible(app: AppHandle) -> Result<bool, String> {
    let ball = app
        .get_webview_window(BALL_WINDOW_LABEL)
        .ok_or_else(|| "ball window not found".to_string())?;

    ball.is_visible().map_err(|error| error.to_string())
}

#[tauri::command]
fn is_ball_visibility_enabled() -> bool {
    BALL_VISIBILITY_ENABLED.load(Ordering::SeqCst)
}

#[tauri::command]
fn show_main_window(app: AppHandle) -> Result<(), String> {
    let window = app
        .get_webview_window(MAIN_WINDOW_LABEL)
        .ok_or_else(|| "main window not found".to_string())?;

    center_main_window_on_first_reveal(&window);
    let _ = window.unminimize();
    window.show().map_err(|error| error.to_string())?;
    window.set_focus().map_err(|error| error.to_string())?;
    let _ = app.emit(MAIN_VISIBILITY_EVENT, true);

    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            if args.iter().any(|arg| arg.as_str() == AUTOSTART_ARG) {
                return;
            }
            reveal_main_window(app);
        }))
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec![AUTOSTART_ARG]),
        ))
        .invoke_handler(tauri::generate_handler![
            set_ball_visible,
            is_ball_visible,
            is_ball_visibility_enabled,
            show_main_window
        ])
        .setup(|app| {
            let ball_visibility_enabled =
                read_ball_visibility_preference(app.path().app_config_dir().ok().as_deref());
            BALL_VISIBILITY_ENABLED.store(ball_visibility_enabled, Ordering::SeqCst);
            let start_hidden = is_autostart_launch();
            let main_window = create_main_window(app.handle(), start_hidden)?;
            attach_main_close_handler(app.handle(), &main_window);
            create_ball_window(app.handle())?;
            init_autostart_default(app.handle());
            build_tray(app.handle())?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running MindMap");
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rect(x: i32, y: i32, width: u32, height: u32) -> PhysicalRect<i32, u32> {
        PhysicalRect {
            position: PhysicalPosition::new(x, y),
            size: PhysicalSize::new(width, height),
        }
    }

    #[test]
    fn centers_window_in_primary_work_area() {
        let work_area = rect(0, 0, 1920, 1080);

        expect_position(
            centered_window_position(&work_area, PhysicalSize::new(1296, 839)),
            (312, 120),
        );
    }

    #[test]
    fn centers_window_on_negative_origin_monitor() {
        let work_area = rect(-1920, -40, 1920, 1040);

        expect_position(
            centered_window_position(&work_area, PhysicalSize::new(1280, 800)),
            (-1600, 80),
        );
    }

    #[test]
    fn anchors_oversized_window_to_work_area_origin() {
        let work_area = rect(1920, 0, 1280, 720);

        expect_position(
            centered_window_position(&work_area, PhysicalSize::new(1600, 900)),
            (1920, 0),
        );
    }

    #[test]
    fn main_window_config_stays_resizable_to_a_small_size() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).expect("valid config json");
        let main = config["app"]["windows"]
            .as_array()
            .and_then(|windows| windows.iter().find(|window| window["label"] == "main"))
            .expect("main window config");

        assert_eq!(main["resizable"], true);
        assert!(main["minWidth"]
            .as_f64()
            .is_some_and(|width| width <= 640.0));
        assert!(main["minHeight"]
            .as_f64()
            .is_some_and(|height| height <= 480.0));
    }

    #[test]
    fn main_window_config_uses_transparent_webview2_with_opaque_fallback() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).expect("valid config json");
        let main = config["app"]["windows"]
            .as_array()
            .and_then(|windows| windows.iter().find(|window| window["label"] == "main"))
            .expect("main window config");

        // transparent lets WebView2 composite on its own surface instead of the DWM
        // redirection bitmap, avoiding black/white bars during edge resizing.
        assert_eq!(main["transparent"], true);
        // Window-level fallback matching --bg before the opaque web content paints.
        assert_eq!(main["backgroundColor"], "#f6f7f8");
    }

    fn temp_config_dir(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "mindmap-test-{name}-{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).expect("create temp config dir");
        dir
    }

    #[test]
    fn parses_ball_visibility_preference_values() {
        assert!(parse_ball_visibility_preference("enabled"));
        assert!(parse_ball_visibility_preference("  ENABLED\n"));
        assert!(parse_ball_visibility_preference(""));
        assert!(!parse_ball_visibility_preference("hidden"));
        assert!(!parse_ball_visibility_preference(" HIDDEN "));
        assert!(!parse_ball_visibility_preference("false"));
        assert!(!parse_ball_visibility_preference("0"));
    }

    #[test]
    fn missing_ball_visibility_preference_defaults_to_enabled() {
        let dir = temp_config_dir("missing");
        assert!(read_ball_visibility_preference(Some(&dir)));
        assert!(read_ball_visibility_preference(None));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn ball_visibility_preference_round_trips_on_disk() {
        let dir = temp_config_dir("round-trip");
        assert!(read_ball_visibility_preference(Some(&dir)));

        write_ball_visibility_preference(Some(&dir), false).expect("persist hidden");
        assert_eq!(
            std::fs::read_to_string(dir.join(BALL_VISIBILITY_PREF_FILE)).expect("read pref"),
            BALL_VISIBILITY_HIDDEN_TEXT
        );
        assert!(!read_ball_visibility_preference(Some(&dir)));

        write_ball_visibility_preference(Some(&dir), true).expect("persist enabled");
        assert_eq!(
            std::fs::read_to_string(dir.join(BALL_VISIBILITY_PREF_FILE)).expect("read pref"),
            BALL_VISIBILITY_ENABLED_TEXT
        );
        assert!(read_ball_visibility_preference(Some(&dir)));

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn ball_visibility_preference_creates_missing_config_dir() {
        let base = temp_config_dir("nested");
        let dir = base.join("config");
        write_ball_visibility_preference(Some(&dir), false).expect("persist hidden");
        assert!(!read_ball_visibility_preference(Some(&dir)));
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn manual_hide_blocks_show_requests_but_allows_hiding() {
        assert!(effective_ball_visibility(true, true));
        assert!(!effective_ball_visibility(true, false));
        assert!(!effective_ball_visibility(false, true));
        assert!(!effective_ball_visibility(false, false));
    }

    fn expect_position(actual: PhysicalPosition<i32>, expected: (i32, i32)) {
        assert_eq!((actual.x, actual.y), expected);
    }
}
