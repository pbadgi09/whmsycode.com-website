# How Edit●r – Compressor Works (Technical Reference)

A thorough, accurate walkthrough of how the **Edit●r – Compressor** iOS app is built and how it compresses video. It is written so that an iOS engineer, a general software engineer, and an app reviewer can all follow it: each framework is explained in plain terms before describing how the app uses it, and every technical claim here reflects the actual shipping source code (v1.0).

> Scope note: this describes the **shipped v1.0 behavior only**. Features that were cut before release (e.g. batch compression) are intentionally not documented.

---

## 1. Overview

**Edit●r – Compressor** is a native iOS app that **compresses videos** from your Photos library to make them smaller, while trying to preserve visual quality, orientation, color, and metadata.

- **Platform:** iOS, **iPhone only** (`TARGETED_DEVICE_FAMILY = 1`).
- **Minimum OS:** **iOS 18.0** (`IPHONEOS_DEPLOYMENT_TARGET = 18.0`).
- **Orientation:** **Portrait only**.
- **Appearance:** forced **dark mode** (`.preferredColorScheme(.dark)`).
- **Language/UI:** 100% **Swift** + **SwiftUI**.
- **Version / bundle id:** `1.0` / `com.pranavbadgi.EditorCompressor`.
- **Media handled:** **video only** — there is no image/photo compression anywhere in the codebase.

**What happens when you compress a video (in one paragraph):** You pick a video from your photo library and choose a target size (a percentage of the original) plus a quality mode. The app reads the original video frame-by-frame and re-encodes it at a lower bitrate using Apple's media pipeline (`AVAssetReader` → `AVAssetWriter`), targeting your chosen percentage of the original size. The audio is copied through untouched, the video's rotation and color information are preserved, and the result is written to a temporary `.mp4` file. When it finishes, the compressed video is saved back into your Photos library (optionally keeping the original's date, location, and albums), and you can then delete the original to reclaim space.

---

## 2. Architecture at a Glance

The app follows a lightweight **MVVM** structure built entirely on Apple's modern declarative stack:

- **SwiftUI** for all UI (no UIKit view controllers).
- **Observation** (`@Observable`) for view models and shared app state.
- **SwiftData** for the single persisted settings record.
- **Swift Concurrency** (`async/await`, `@MainActor`) throughout.

### Launch gate

The app's entry point is `Edit_r___CompressorApp.swift`, a SwiftUI `@main App`. On startup it:

1. Registers the bundled **Ubuntu** fonts (`FontRegistration.registerAll()`).
2. Configures a muted audio session (`AudioSession.configureForMutedPlayback()`), so video previews never hijack the user's music.
3. Sweeps leftover temp files from a prior crash (`TempCleanup.sweep()`), on a background task.
4. Builds the SwiftData `ModelContainer` for `UserSettings`.

The root view is a `ZStack` that gates between three states:

```
Splash  →  Onboarding (3-page for fresh installs / 1-page welcome for returning users)  →  Home
```

### Screen flow

```
RootView (ZStack, dark mode)
├── SplashView                 (animated launch)
├── OnboardingView             (.full or .welcome)
└── HomeView                   (album + video browser, stays resident)
    ├── SettingsView           (sheet: metadata & saving toggles, storage stats)
    └── CompressView           (one selected video)
        ├── size slider + presets + quality toggle
        ├── 10-second preview
        └── CompressResultView (savings, share, delete original, done)
```

### The single-job model + MiniPlayerBar

Compression state would normally live inside `CompressView` and die when that screen is dismissed. To let a compression keep running while the user navigates away, the active job is **hoisted to an app-level owner**, `CompressionJobManager`. When a job is running but its own screen isn't on top, a Spotify-style **`MiniPlayerBar`** floats over Home so the user can watch progress and tap to return. Only **one job runs at a time**.

---

## 3. Frameworks Used

Each framework below is actually `import`ed in the codebase. For each: what it is → how this app uses it → official docs.

### SwiftUI
*What it is:* Apple's declarative UI framework — you describe what the UI should look like for a given state, and the system keeps the screen in sync as that state changes.
*How this app uses it:* Every screen, transition, animation, and control is SwiftUI. The whole app is a SwiftUI `App` scene; there are no UIKit view controllers.
📖 https://developer.apple.com/documentation/swiftui

### Observation (`@Observable`)
*What it is:* A framework (and macro) that makes a plain Swift class observable, so SwiftUI automatically re-renders only the views that read a property when it changes. It's the modern replacement for `ObservableObject`/`@Published`.
*How this app uses it:* The view models (`CompressViewModel`, `HomeViewModel`, `OnboardingViewModel`) and the shared `AppState` and `CompressionJobManager` are all `@Observable` classes.
📖 https://developer.apple.com/documentation/observation

### SwiftData
*What it is:* Apple's modern persistence framework. You annotate a class with `@Model` and SwiftData stores it in a local database, with automatic lightweight migrations when you add properties.
*How this app uses it:* A single `UserSettings` `@Model` row stores preferences and stats (see §6). A `ModelContainer` is created at launch and injected into the SwiftUI environment.
📖 https://developer.apple.com/documentation/swiftdata

### AVFoundation
*What it is:* Apple's large media framework for reading, writing, editing, and playing audio/video. It exposes assets (`AVAsset`), per-track reading (`AVAssetReader`), per-track writing (`AVAssetWriter`), and playback (`AVPlayer`).
*How this app uses it:* This is the engine room. It powers the actual transcode (reader → writer), metadata extraction, the looping video previews, and the result playback. Details in §4.
📖 https://developer.apple.com/documentation/avfoundation

### VideoToolbox
*What it is:* A low-level framework for hardware-accelerated video encoding/decoding and the constants that describe codec profiles and levels.
*How this app uses it:* It's imported by the compressor to reference the HEVC 10-bit profile constant `kVTProfileLevel_HEVC_Main10_AutoLevel` when encoding HDR sources. The heavy lifting of encoding is driven through AVFoundation's settings dictionaries, which in turn use VideoToolbox encoders.
📖 https://developer.apple.com/documentation/videotoolbox

### Photos (PhotoKit)
*What it is:* The framework for reading and modifying the user's photo and video library — fetching assets (`PHAsset`), loading them (`PHImageManager`), and making additions/edits atomically (`PHPhotoLibrary.performChanges`).
*How this app uses it:* Videos are browsed and loaded from the library as `PHAsset`s, resolved into playable/encodable `AVAsset`s (with automatic iCloud download), and the compressed result is written back via `PHAssetChangeRequest`. See §5.
📖 https://developer.apple.com/documentation/photos
📖 https://developer.apple.com/documentation/photos/phphotolibrary

### CoreLocation
*What it is:* Apple's location framework; its `CLLocation` type represents a geographic coordinate (plus altitude, accuracy, timestamp).
*How this app uses it:* It handles the `CLLocation` attached to a source video so the app can optionally re-attach the original's location to the compressed copy. The app does **not** request or track the device's live location.
📖 https://developer.apple.com/documentation/corelocation

### UIKit (haptics & system URLs)
*What it is:* The older, imperative iOS UI framework. Even in a SwiftUI app it's still the home of some system services.
*How this app uses it:* Only for a couple of system services — `UIImpactFeedbackGenerator` for haptic taps on interactions/compression milestones, and opening system URLs. There are no UIKit screens.
📖 https://developer.apple.com/documentation/uikit/uiimpactfeedbackgenerator

### Core Text
*What it is:* A low-level text and font framework; among other things it can register custom fonts with the system at runtime.
*How this app uses it:* `FontRegistration` uses Core Text to register the bundled **Ubuntu** font family at launch so the app's typography is available app-wide.
📖 https://developer.apple.com/documentation/coretext

### StoreKit
*What it is:* Apple's framework for commerce and App Store integration, including the "ask the user to rate the app" prompt.
*How this app uses it:* Only for the review request — the SwiftUI `requestReview` action is triggered at a natural moment (see §7). There are no in-app purchases in v1.0.
📖 https://developer.apple.com/documentation/storekit/requestreviewaction

### Foundation
*What it is:* The base framework underpinning virtually all Apple apps — dates, URLs, file management, numbers, strings.
*How this app uses it:* File handling for temp outputs, `FileManager` operations, byte/size formatting, dates, and general utilities.
📖 https://developer.apple.com/documentation/foundation

### FlowingTiles (third-party)
*What it is / how this app uses it:* The **only** third-party dependency — an external Swift Package (`FlowingTiles` 1.0.12, from `github.com/pbadgi09/FlowingTiles.git`) that provides the album-tile + video-grid browsing UI (`FlowingBrowser`) used on the Home screen. Everything else is first-party Apple frameworks. There are no CocoaPods or Carthage dependencies.

---

## 4. How Compression Works (the centerpiece)

All compression lives in `Core/Compression/VideoCompressor.swift`. This is the most important part of the app, so it's worth building up from first principles before looking at the code.

### 4.0 First, what "compressing a video" actually means

A video file is a **container** (here, `.mp4`) holding one or more **tracks** — typically one video track and one audio track. The video track is not stored as a stack of full images; that would be enormous. Instead a **codec** (coder–decoder, e.g. H.264 or HEVC) stores the footage as a compact stream: a few complete "key" frames plus, in between, only the *differences* from previous frames. To display the video, a decoder reconstructs the full frames; to create or re-encode it, an encoder does the reverse.

The single most important number for file size is the **bitrate** — how many bits the codec is allowed to spend per second of video (measured in Mbps / kbps). More bits per second means more detail retained and a bigger file; fewer bits means a smaller file but more visible compression artifacts. Because a clip's duration is fixed, the math is simply:

```
file size  ≈  bitrate  ×  duration
```

So the lever this app pulls to shrink a video is **bitrate**. It re-encodes the footage with a lower bits-per-second budget. This is **lossy** — discarded detail can't be recovered — which is the fundamental trade-off: smaller file vs. less fidelity. The app deliberately keeps the resolution, frame rate, and audio the same (see below), so bitrate is the *only* thing being reduced, which makes the result predictable.

### 4.1 Why a custom "transcode" pipeline instead of a preset

Re-encoding from one encoded form to another is called **transcoding**: *decode* the source back into raw frames, then *re-encode* those frames with new settings.

AVFoundation ships an easy, high-level API for this called `AVAssetExportSession`, driven by named presets (e.g. "medium quality"). But presets only let you pick a rough quality bucket — they **can't hit an arbitrary size target.** If a user asks for "57% of the original size," no preset can guarantee that.

So the app builds its own **bitrate-targeted transcoder**. The key idea: it first measures the *source's* bitrate, then re-encodes at `percent` × that bitrate. Since size ≈ bitrate × duration and the duration is unchanged, the output size lands at roughly `percent` of the original. That direct control over the target is the whole reason for the custom pipeline.

### 4.2 The reader → writer pipeline

The transcode is a classic AVFoundation **decode → re-encode** loop built from two objects:

- **`AVAssetReader`** opens the source and hands out its frames as raw **sample buffers**, one track at a time, through an **`AVAssetReaderTrackOutput`**.
- **`AVAssetWriter`** takes frames, encodes them with the chosen settings, and writes them into the new file, one track at a time, through an **`AVAssetWriterInput`**.

The app wires one reader-output → writer-input pair per track, then "pumps" samples from reader to writer until each track runs dry:

```
            ┌─────────── source .mp4 (PHAsset → AVAsset) ───────────┐
            │                                                        │
     video track                                              audio track
            │                                                        │
   AVAssetReaderTrackOutput                               AVAssetReaderTrackOutput
   (decode, pixel format set)                             (raw, no settings)
            │                                                        │
            ▼                                                        ▼
   AVAssetWriterInput                                       AVAssetWriterInput
   (RE-ENCODE at target bitrate,                           (PASS-THROUGH, copied
    H.264 or HEVC, same W×H)                                verbatim — not re-encoded)
            │                                                        │
            └──────────────► AVAssetWriter interleaves ◄─────────────┘
                                      │
                                      ▼
                       editor-compress-<uuid>.mp4  (temp dir)
```

Each pair is driven on its own serial dispatch queue; the writer interleaves the tracks into the final file. Only the **video** track is actually re-encoded — the audio pair is a straight copy (see §4.9).

### 4.3 The bitrate math (with a worked example)

The target bitrate is computed from the source's measured bitrate:

```swift
let sourceBits = dataRate > 0 ? dataRate : 8_000_000          // source bitrate, or assume 8 Mbps
let targetBits = max(250_000, Int(sourceBits * Float(clamped) / 100))
```

- `sourceBits` comes from the video track's `estimatedDataRate` (bits per second). If the system can't report it, the app assumes **8 Mbps**.
- `clamped` is the user's chosen percentage, bounded to the valid range **1–99%** (`percentRange = 1...99`; default **57%**).
- A hard floor of **250 kbps** prevents an unwatchable result at very small percentages.

So the rule is: **target bitrate = percent% of the source bitrate, never below 250 kbps.**

**Worked example.** A 60-second clip recorded at 20 Mbps is about `20 Mbps × 60 s ÷ 8 = 150 MB`. At the default 57%, the target becomes `20 × 0.57 ≈ 11.4 Mbps`, so the output is roughly `11.4 × 60 ÷ 8 ≈ 85 MB` — about 57% of the original, as intended. (It's an estimate, not a guarantee: real encoders vary the instantaneous bitrate around the average to protect quality, so the final size lands *near* the target.)

### 4.4 Codec choice: H.264 vs HEVC

The app offers two quality modes (`CompressionQuality` in `CompressionSettings.swift`):

| Mode | Codec | Caption in UI |
|------|-------|---------------|
| `.standard` | **H.264** | "Standard: Best for sharing" |
| `.efficient` | **HEVC** (H.265) | "Efficient: Smallest file size" |

The two codecs make different trade-offs. **H.264** (AVC) is the most universally supported video codec on earth — it plays everywhere, which is why it's the "best for sharing" default. **HEVC** (H.265) is a newer codec that is roughly twice as efficient, so at the same visual quality it produces a noticeably smaller file (or at the same bitrate, better quality) — but older devices and some platforms can't play it. In this app the codec choice is independent of the percentage: it decides *how* the bits are encoded, while the percentage decides *how many* bits. The codec is selected directly in the writer's video settings:

```swift
AVVideoCodecKey: quality == .efficient ? AVVideoCodecType.hevc : AVVideoCodecType.h264
```

### 4.5 Resolution and rotation are preserved

The transcoder does **not** downscale. The output width/height equal the source's `naturalSize`:

```swift
AVVideoWidthKey:  Int(naturalSize.width),
AVVideoHeightKey: Int(naturalSize.height),
```

Rotation is preserved by copying the source track's `preferredTransform` onto the writer input (`videoInput.transform = transform`), so a portrait clip stays portrait.

### 4.6 The video settings dictionary

The compression properties applied to the encoder:

```swift
var compression: [String: Any] = [AVVideoAverageBitRateKey: targetBits]
if fps > 0 { compression[AVVideoExpectedSourceFrameRateKey] = Int(fps.rounded()) }
if useTenBit { compression[AVVideoProfileLevelKey] = kVTProfileLevel_HEVC_Main10_AutoLevel as String }
```

- `AVVideoAverageBitRateKey` is the target bitrate computed above.
- `AVVideoExpectedSourceFrameRateKey` hints the encoder about the frame rate (the source rate is preserved; frames aren't dropped by design).
- `AVVideoProfileLevelKey` is set only for 10-bit HEVC (see next).

### 4.7 10-bit HDR handling

If the source is HDR and the user picked the efficient (HEVC) mode, the app keeps **10-bit** depth; otherwise it uses 8-bit:

```swift
let useTenBit = preferTenBit && quality == .efficient
let readerSettings: [String: Any] = [
    kCVPixelBufferPixelFormatTypeKey as String: useTenBit
        ? kCVPixelFormatType_420YpCbCr10BiPlanarVideoRange
        : kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange
]
```

10-bit is only honored for HEVC because H.264 (as used here) is an 8-bit path. The `preferTenBit` flag is set by the caller when the source's detected bit depth is ≥ 10.

### 4.8 Color-space preservation (and a crash it avoids)

To keep SDR/HDR content correctly signaled, the app copies the source's color tags — color primaries, transfer function, and YCbCr matrix — from the source format description into the output:

```swift
if colorProps.count == 3 { videoSettings[AVVideoColorPropertiesKey] = colorProps }
```

Crucially, `AVVideoColorPropertiesKey` is **all-or-nothing**: the dictionary must contain **all three** keys or none. Some sources (screen recordings, certain exported clips) only tag one or two. Passing an incomplete set makes `AVAssetWriterInput` throw and crash, so the app only sets this key when all three tags are present, otherwise it lets AVFoundation infer them.

### 4.9 Audio is passed through untouched

Audio is **not re-encoded**. The audio reader output and writer input both use `outputSettings: nil`, with a `sourceFormatHint`, so the original audio samples are copied verbatim. This keeps audio quality identical and saves processing time.

### 4.10 Output file

The result is written as an **MP4** to the system temporary directory with a unique name:

```swift
let outputURL = FileManager.default.temporaryDirectory
    .appendingPathComponent("editor-compress-\(UUID().uuidString).mp4")
```

(The `editor-compress-` prefix is what the launch-time temp sweep looks for — see §7.)

### 4.11 Progress and cancellation

The sample-pump loop uses `requestMediaDataWhenReady(on:)` and `copyNextSampleBuffer()`/`append()`. For progress, it reads each video sample's presentation timestamp (PTS), converts it to a 0...1 fraction of the duration, and reports it — **throttled to roughly one update per 0.25 seconds** to avoid flooding the UI.

Cancellation is thread-safe: a `Bool` flag guarded by an `NSLock` is checked on every sample. When set, the loop finishes the inputs, the writer is cancelled, and the partial output file is deleted.

```swift
nonisolated func cancel() {
    lock.lock(); cancelled = true; lock.unlock()
}
```

---

## 5. The Compression Workflow, End to End

Orchestration lives in `Features/Compress/ViewModels/CompressViewModel.swift` (a `@MainActor @Observable` class). The flow:

1. **Selection & loading.** The user picks a video on Home. The view model resolves the `PHAsset` into an `AVAsset` with `PHImageManager.requestAVAsset(forVideo:options:)`. `isNetworkAccessAllowed = true` lets it **download from iCloud** if the clip isn't local, and a progress handler surfaces download progress so the UI isn't an indefinite spinner.

2. **Metadata extraction.** The app reads the source's resolution, frame rate, codec (HEVC / H.264 / ProRes), color space (Rec. 709 / Display P3 / Rec. 2020), bit depth (10-bit inferred from an HDR transfer function such as PQ or HLG), capture date, location, and camera model.

3. **Preview (optional).** The user can generate a **10-second preview** of the compressed result. This runs the same compressor but limited via a `CMTimeRange`, then loops the clip with `AVQueuePlayer` + `AVPlayerLooper` so the user can judge quality before committing.

4. **Run.** Tapping Compress calls `startCompression(...)`, which runs `VideoCompressor` and drives a `CompressionPhase` state machine: `.idle → .compressing(fraction) → .finished(result)` (or `.failed`).

5. **Save to Photos.** On success, `CompressionSaver` writes the output into the library via `PHPhotoLibrary.shared().performChanges` using `PHAssetChangeRequest.creationRequestForAssetFromVideo(atFileURL:)`. Honoring the user's settings, it can:
   - restore the original's **creation date** (`embedDateTime`),
   - restore the original's **location** (`embedLocation`),
   - add the new asset to the **same albums** the source belonged to (`saveToSourceAlbums`).

6. **Metadata embedding.** When `embedDeviceCamera` is on, container-level metadata (`Make = "Apple"`, the camera `Model`, and `Software = "Edit●r"`) is written into the output via `AVMutableMetadataItem`.

7. **Delete original (optional).** From the result screen the user can delete the source via `CompressionSaver.deleteOriginals(...)`, which triggers the standard system deletion confirmation. The reclaimed bytes (`original − compressed`) are added to the running storage-saved stat.

---

## 6. Data, Persistence & Settings

A single SwiftData `@Model` row, `UserSettings` (`Models/UserSettings.swift`), holds everything persistent. New fields carry defaults so SwiftData can lightweight-migrate existing installs.

| Field | Default | Meaning |
|-------|---------|---------|
| `hasCompletedOnboarding` | `false` | Whether onboarding has been seen (full vs. welcome flow). |
| `keepMetadata` | `true` | Master switch for all metadata embedding. |
| `embedDateTime` | `true` | Restore original creation date on the compressed copy. |
| `embedLocation` | `true` | Restore original GPS location. |
| `embedDeviceCamera` | `false` | Embed make/model/software tags. |
| `saveToSourceAlbums` | `true` | Add the compressed video to the source's albums. |
| `defaultPercent` | `57` | Default target size percentage. |
| `defaultQualityRaw` | `"standard"` | Default quality mode (serialized). |
| `storageSavedBytes` | `0` | Cumulative space reclaimed, shown in Settings. |
| `successfulCompressions` | `0` | Used to gate the review prompt. |
| `lastReviewPromptVersion` | `""` | Ensures the review prompt shows at most once per app version. |

---

## 7. Reliability & Housekeeping

- **Honest background pause/resume** (`App/CompressionJobManager.swift`). While the app is **foregrounded**, a running job simply keeps going off-screen. When the app is **backgrounded**, an `AVAssetWriter` transcode can't be resumed, so the app **cancels it and marks the job paused**; resuming re-encodes **from the beginning**. The code and UI are deliberately honest about this iOS limitation rather than faking a resume.
- **Disk-space guard** (`DiskSpace`). Before committing, the app checks there's room, budgeting roughly `max(2× estimated output, 50 MB)` of free space.
- **Temp sweep** (`TempCleanup`). At launch the app deletes any stale `editor-compress-*.mp4` files left behind by a prior crash or force-quit.
- **Haptics** (`HapticFeedback`). Impact feedback fires on key interactions and on compression completion (a medium tap, then a rigid tap).
- **Review prompting** (`ReviewPrompter`). Counts successful compressions and asks for an App Store review only **from the 2nd success onward, and at most once per app version** (the system itself also caps prompts). It never prompts during automated UI tests.
- **Muted audio session** (`AudioSession`). Configured for muted playback at launch so the always-playing video backdrops never interrupt the user's own audio.

---

## 8. Privacy & Data Handling

- **All compression happens on-device.** The transcode is performed locally by AVFoundation/VideoToolbox; nothing is uploaded for processing.
- **No analytics or backend servers** appear anywhere in the codebase.
- **The only network activity** is Apple's own **iCloud download** of a video the user selected, which happens only because `isNetworkAccessAllowed = true` is set when loading a not-yet-local clip from the user's own library.
- **Photo library access** is gated by the standard iOS permission prompt; the usage string is: *"Edit●r needs access to your videos so you can browse and compress them."*
- **Location** is only ever read from a video the user is compressing (to optionally re-attach it); the app does not use Core Location to track the device.

---

## 9. Apple Documentation Links

**UI & app model**
- SwiftUI — https://developer.apple.com/documentation/swiftui
- SwiftData — https://developer.apple.com/documentation/swiftdata
- Observation — https://developer.apple.com/documentation/observation
- Foundation — https://developer.apple.com/documentation/foundation

**Media / compression**
- AVFoundation — https://developer.apple.com/documentation/avfoundation
- AVAsset — https://developer.apple.com/documentation/avfoundation/avasset
- AVAssetReader — https://developer.apple.com/documentation/avfoundation/avassetreader
- AVAssetReaderTrackOutput — https://developer.apple.com/documentation/avfoundation/avassetreadertrackoutput
- AVAssetWriter — https://developer.apple.com/documentation/avfoundation/avassetwriter
- AVAssetWriterInput — https://developer.apple.com/documentation/avfoundation/avassetwriterinput
- Video settings keys (bitrate, codec, color) — https://developer.apple.com/documentation/avfoundation/video-settings
- AVPlayerLooper — https://developer.apple.com/documentation/avfoundation/avplayerlooper
- VideoToolbox — https://developer.apple.com/documentation/videotoolbox

**Library, location, text, commerce**
- Photos (PhotoKit) — https://developer.apple.com/documentation/photos
- PHPhotoLibrary — https://developer.apple.com/documentation/photos/phphotolibrary
- PHAssetChangeRequest — https://developer.apple.com/documentation/photos/phassetchangerequest
- PHImageManager — https://developer.apple.com/documentation/photos/phimagemanager
- Core Location — https://developer.apple.com/documentation/corelocation
- Core Text — https://developer.apple.com/documentation/coretext
- StoreKit `requestReview` — https://developer.apple.com/documentation/storekit/requestreviewaction
- UIKit `UIImpactFeedbackGenerator` — https://developer.apple.com/documentation/uikit/uiimpactfeedbackgenerator

---

*This document reflects Edit●r – Compressor v1.0 as implemented in source. Key files referenced: `Edit_r___CompressorApp.swift`, `Core/Compression/VideoCompressor.swift`, `Core/Compression/CompressionSettings.swift`, `Core/Compression/CompressionSaver.swift`, `Features/Compress/ViewModels/CompressViewModel.swift`, `App/CompressionJobManager.swift`, `Models/UserSettings.swift`.*
