# neon tibet

*Paper drum machine*

[Открыть Neon Tibet](https://paper-synth.pages.dev/) · [Шаблон для печати](https://paper-synth.pages.dev/template/)

Бумажная драм-машина: вы рисуете паттерн в клеточках тетради, подписываете сверху конфиг (`BPM`, `SWING`, `STEPS`, `PATCH`), а камера превращает страницу в звучащий бит. Всё работает в браузере — без бэкенда и плагинов.

## Что умеет

- **Сканер страницы.** Живая камера или загруженное фото. OpenCV находит сетку 8 × N, выравнивает перспективу и считает закрашенные клетки; Tesseract читает рукописный конфиг. Углы сетки можно перетаскивать, поля конфига — править вручную.
- **Одна песня, один или несколько паттернов.** Применённый скан переносит сетки, порядок, BPM, свинг, шаги (4–64) и патч в общий проект Drums / Sampler / Mix. В Mix две независимые синхронные дорожки клипов Drums и Sampler. Добавляйте готовые паттерны в каждую, перемещайте их отдельно; пустая ячейка означает тишину. Нажмите клип для редактирования шагов его инструмента. Drums и Sampler редактируют выбранный паттерн без дублирования аранжировки.
- **Секвенсор.** 8 голосов: `KICK`, `SNARE`, `CLAP`, `HAT`, `OPEN`, `RIM`, `TOM`, `TOM FX`. Клик по клетке включает шаг, клик по названию голоса — прослушивает его, `M` — заглушить. Пробел запускает и останавливает плеер.
- **Клавиатура.** `A S D F / J K L ;` играют восемь голосов слева направо. При включённом REC удары добавляются в ближайшие шаги текущего паттерна с учётом свинга; без REC клавиши только прослушивают звук. Clear pattern сохраняет предыдущий рисунок в Collection и очищает текущую сетку.
- **Живой синтез.** Весь звук собирается в Web Audio: осцилляторы, шумовые буферы, свёрточный реверб, дилей, драйв и компрессор. Шесть характеров:
  - `A · DUST` — тёплый саб, зерно, 2-step;
  - `B · GLASS` — колкий металл, воздух, ломаный ритм;
  - `C · RAIN` — мягкая атака, длинный тёмный хвост;
  - `D · TUNNEL` — плотный низ и сухие транзиенты;
  - `E · CHROME` — острые металлические поверхности;
  - `F · HUSH` — мягкие атаки и широкие хвосты.

  D–F — комбинации существующих тембров и настроек, без сторонних записей.
- **Gesture mode (experimental, hidden by default; `NEXT_PUBLIC_ENABLE_GESTURE_MODE=1`).** Откройте режим жестов и разрешите камеру. Сетка и крутилки видны поверх зеркального видео: наведите указательный палец на клетку, согните его для нажатия и выпрямите для следующего нажатия. Сведите пальцы и двигайте руку для крутилок. Распознавание рук работает на устройстве в отдельном Web Worker; камера не запускается до открытия режима.
- **Панель звука.** Для каждого голоса — уровень, тюн, декей и панорама; на общем шине — `DRIVE` и `SPACE`. Всё сохраняется в `localStorage`.
- **Шаблон для печати.** Страница `/template` с сетками Pattern и Song на 4–64 шага (A4, альбомный формат свыше 32 шагов), пустым листом и примером FIRST SONG: BPM 116, SONG 11211.
- **Демо-страница.** `/demo-page.png` — готовое «фото» листа для проверки сканера в один клик (кнопка «Демо на фото»).

## Коллекция и экспорт

**Save** сохраняет копию в этом браузере. Можно выбрать всю песню или текущий паттерн. В **Collection** есть отдельные списки Songs и Patterns. При очистке данных сайта коллекция удаляется.

**Export → WAV** сохраняет стереозвук синтезатора в PCM 16 бит, 44,1 кГц. Паттерн длится один цикл. У песни есть хвост для эффектов. Оба формата доступны в коллекции.

**Export → MIDI** скачивает один цикл паттерна или полную последовательность песни с повторами, темпом и свингом. Формат SMF 0, 480 тиков на четверть, ударные на канале 10. Заглушённые голоса пропускаются. TOM FX использует MIDI-ноту 41. Звук синтезатора и эффекты в MIDI не входят.

## Запуск

```bash
npm install
npm run dev
```

Откройте [http://localhost:3000](http://localhost:3000).

Продакшн-сборка:

```bash
npm run build
npm run start
```

Статическая сборка для публикации в каталоге `out/` на macOS и Linux — `PAPER_STATIC=1 npm run build -- --webpack`. Основной адрес и канонические URL: `https://paper-synth.pages.dev`. Для отдельной сборки его можно переопределить через `NEXT_PUBLIC_SITE_URL`. Для зеркала GitHub Pages используйте `npm run build:pages`. Коллекции и черновики хранятся отдельно в браузере для каждого адреса.

Проверка типов и линтера:

```bash
npx tsc --noEmit
npm run lint
```

## Как нарисовать страницу

1. Возьмите лист в клетку или распечатайте шаблон `/template`.
2. Нарисуйте сетку: до 8 строк и от 4 до 64 столбцов. Активные шаги закрасьте.
3. Над сеткой крупно напишите конфиг в одну строку:
   `BPM 092   SWING 56   STEPS 16   PATCH A`.
4. Для песни расположите паттерны одинаковой ширины друг под другом. Нумерация идёт сверху вниз. Напишите над ними `TITLE: FIRST SONG` и `BPM: 116`, а рядом с сеткой — `SONG: 11211`. Число шагов можно не указывать.
5. Откройте сканер, снимите лист или загрузите фото. Проверьте углы и поля и нажмите «Применить в плеер».

Сканер устойчив к перспективе и неравномерному свету: порог для клеток подстраивается под яркость бумаги, а для конфига используется запасное распознавание по порядку полей, даже если подписи прочитались плохо.

## Технологии

- Next.js 16.5.3 (App Router, Turbopack, Cache Components, React 19.3)
- TypeScript, Tailwind CSS 4
- Web Audio API — синтез без сэмплов
- `@techstark/opencv-js` — поиск сетки и извлечение паттерна
- `tesseract.js` — OCR рукописного конфига
- `lucide-react` — иконки
- Шрифты через `next/font`: Golos Text, JetBrains Mono, Caveat

## Структура

```
src/
  app/
    page.tsx            студия (одна страница)
    template/page.tsx   печатный шаблон
    layout.tsx          шрифты и метаданные
    globals.css         дизайн-система и стили
  components/
    Studio.tsx          состояние страницы, плеер, сохранение
    Transport.tsx       PLAY, BPM, SWING, STEPS, PATCH
    Sequencer.tsx       сетка шагов и дорожки
    SoundPanel.tsx      параметры голоса и мастер-шина
    scanner/            модальный сканер и разметка углов
    TemplateSheet.tsx   A4-лист для печати
    InfoModal.tsx       инструкция
  lib/
    audio.ts            Web Audio движок и голоса
    cv.ts               OpenCV: поиск сетки, извлечение, warpH
    ocr.ts              Tesseract и парсер конфига
    geometry.ts         гомография и работа с углами
    patterns.ts         модель страницы, демо и валидация
    types.ts            типы, голоса, патчи, константы
public/
  vendor/               self-hosted OpenCV.js и Tesseract.js
  tessdata/             eng.traineddata.gz
  demo-page.png         демо-страница для сканера
scripts/
  generate-demo-page.mjs  пересборка public/demo-page.png
```

## Заметки

- Сканер и OCR грузятся лениво: OpenCV.js подключается только при открытии сканера, Tesseract — при первом распознавании. Фото и звук не покидают браузер.
- `public/vendor` и `public/tessdata` занимают около 42 МБ — это локальные копии OpenCV.js (13 МБ), воркера и ядер Tesseract и английской модели. Для работы сканера без внешних CDN они лежат в репозитории.
- Демо-страницу можно пересобрать командой `node scripts/generate-demo-page.mjs` (нужен `sharp`, используется из зависимостей Next.js).

### Local sampler prototype

The header switches between **Drums**, **Sampler**, and **Mix**. Both instruments use
the same audio clock, BPM, swing and transport. Mix lets you edit both patterns
while the instruments continue playing. The sample bank is a separate 16-step
loop with four voices, level, pitch, and mute; originals are regenerated on reload.
Loaded audio and the sample pattern currently stay in the browser session;
existing WAV/MIDI exports contain the drum instrument only.

For local import, install `yt-dlp` and `ffmpeg` and run the two commands in separate terminals:

```sh
npm run dev
npm run sampler:local
```

Open http://localhost:3000 and choose Sampler. Select a pad, paste a YouTube
video URL, then enter start/end in seconds or mm:ss. Leave them blank for a
random approximately 1.5-second slice, or press Random slice. Explicit slices
are limited to 0.05–8 seconds. Audio file import works directly in the browser.
The importer runs on loopback only, accepts requests only from the local studio,
does not use browser cookies, and deletes its temporary downloads. It is not a
public hosting service and is not included in the static deployment.

Use only audio whose download and reuse are allowed by applicable rights and
[YouTube's terms](https://www.youtube.com/t/terms). A short duration is not a
copyright exemption. If a video cannot be imported, use an authorized audio
file instead.
