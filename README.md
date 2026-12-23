# YouTube Music Liquid

Неофициальный плеер YouTube Music для Windows 10 и 11 x64. Интерфейс меняет цвета под обложку текущего трека. В трее можно управлять воспроизведением, громкостью и настройками плеера.

**[Скачать последнюю версию для Windows](https://github.com/Liebezx/YouTube-Music-Liquid/releases/latest)**

## Запуск

1. Скачайте ZIP с пометкой Windows x64 в разделе Releases.
2. Распакуйте архив в отдельную папку и запустите EXE. Если запущена другая версия плеера, сначала закройте её через меню в трее.
3. Войдите в свой аккаунт YouTube Music для доступа к библиотеке.

Для работы нужны интернет и [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/). Плеер использует профиль текущего пользователя Windows. Версия из ZIP не требует установки. Процессы WebView2 могут отображаться в Диспетчере задач отдельной группой.

## Что изменилось в 7.6.2

- Сохранились тёмный фон основного окна, цвета обложки и полупрозрачное меню в трее.
- Шестерёнка открывает настройки без всплывающей подсказки.
- В разделе «Система» остались очистка кэша и сброс сессии.
- Проверка обновлений отключена. Новые версии можно скачать вручную в [Releases](https://github.com/Liebezx/YouTube-Music-Liquid/releases).

## Сборка из исходников

Понадобятся Rust stable с целью x86_64-pc-windows-msvc, Visual Studio Build Tools с компонентами C++ и Windows SDK, Git и WebView2. Для тестов интерфейса нужен Node.js 24.

```powershell
cargo build --release --locked --manifest-path src-tauri/Cargo.toml --bin yt-music-tauri
node --test tests/*.test.mjs
cargo test --locked --manifest-path src-tauri/Cargo.toml --lib
```

Готовый файл находится в `src-tauri/target/release/yt-music-tauri.exe`. При распространении приложите файлы LICENSE и THIRD_PARTY_NOTICES.md.

## Авторы и лицензия

Версия Liquid поддерживается [Liebezx](https://github.com/Liebezx). Основана на [ytm-tauri](https://github.com/xzelleiv/ytm-tauri) от xzelleiv и оригинальной работе Henix.

[Лицензия MIT](LICENSE) · [Сторонние компоненты](THIRD_PARTY_NOTICES.md)

Проект не связан с Google или YouTube.
