# YouTube Music Liquid

Неофициальный плеер YouTube Music для Windows 10 и 11 x64. Интерфейс меняет цвета под обложку текущего трека. В трее можно управлять воспроизведением, громкостью и настройками плеера.

**[Скачать последнюю версию для Windows](https://github.com/Liebezx/YouTube-Music-Liquid/releases/latest)**

## Запуск

1. Скачайте ZIP с пометкой Windows x64 в разделе Releases.
2. Распакуйте архив в отдельную папку и запустите EXE. Если запущена другая версия плеера, сначала закройте её через меню в трее.
3. Войдите в свой аккаунт YouTube Music для доступа к библиотеке.

Для работы нужны интернет и [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/). Плеер использует профиль текущего пользователя Windows. Версия из ZIP не требует установки. Процессы WebView2 могут отображаться в Диспетчере задач отдельной группой.

## Обновления с версии 7.6.4

В «Настройках → Система» указаны версия плеера и последний стабильный релиз на GitHub. Проверка выполняется через восемь секунд после запуска и затем каждые шесть часов. Для проверки вручную нажмите «Проверить».

Если вышла более новая стабильная сборка, плеер скачает архив в фоне и проверит подпись. Обновление применяется при полном выходе, включая команду «Выход» в трее. Сворачивание не прерывает воспроизведение. При следующем запуске откроется новая версия. Установленная версия не понижается.

Для подписанного выпуска Windows x64 запустите в PowerShell 7.2 или новее на машине с ключом издателя команду `./scripts/package-liquid.ps1 -Executable ./src-tauri/target/release/yt-music-tauri.exe -OutputDirectory .`. Скрипт создаст ZIP с подписью Liquid, без публикации. Прикрепите полученный архив с исходным именем к стабильному релизу с тегом `vX.Y.Z`. Для обновления старых версий до 7.6.4 нужна однократная ручная установка.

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
