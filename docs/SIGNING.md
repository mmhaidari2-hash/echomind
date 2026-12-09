# EchoMind Android release signing

## Why stable signing

Android only installs an update over an existing app when the new APK is
signed with the **same key** as the installed one (and carries a higher
`versionCode`). Until now CI built debug APKs, and every CI run generated a
fresh debug key — so each new APK had a different signature and could not
install over the previous one. The user had to uninstall EchoMind first,
losing the in-place update path (and risking local app data).

With one stable release key, every signed build installs over the previous
signed build. No uninstall, no data loss.

## How it works

- `frontend/android/app/build.gradle` reads the release signing config from
  environment variables first, then from a local `keystore.properties`, and
  otherwise falls back to the debug key so local builds keep working with no
  secrets at all (it prints a warning when the fallback is used).
- CI (`.github/workflows/android-apk.yml`) checks whether the signing
  secrets exist:
  - **Secrets present** → decodes the keystore, builds `assembleRelease`,
    verifies the signature with `apksigner`, and uploads the
    `echomind-android-release` artifact.
  - **Secrets absent** → builds the debug APK exactly as before, so CI
    stays green while the key is being set up.
- CI sets `versionCode` to `1000 + <workflow run number>`, so it always
  rises and in-place updates are accepted. Local builds default to
  `versionCode 1` unless `ECHOMIND_VERSION_CODE` is set.

## Secrets (GitHub → Settings → Secrets and variables → Actions)

| Secret name | Value |
| --- | --- |
| `ECHOMIND_KEYSTORE_BASE64` | The release keystore file, base64-encoded |
| `ECHOMIND_KEYSTORE_PASSWORD` | Keystore password |
| `ECHOMIND_KEY_ALIAS` | Key alias inside the keystore (`echomind-release`) |
| `ECHOMIND_KEY_PASSWORD` | Key password (same as the keystore password) |

The keystore file and its passwords are **never** committed to this repo
(`*.keystore`, `*.jks` and `keystore.properties` are gitignored). The
keystore lives in GitHub secrets (base64) plus one offline backup held by
the owner. Losing the keystore means future builds can no longer update
installed copies — treat the backup like a password.

## One-time migration for existing installs

Builds installed so far are debug-signed, each with its own throwaway key.
The first stable-signed release therefore cannot install over them:
**uninstall the old EchoMind once, then install the signed release.**
From that build on, every update installs in place.

When EchoMind ships through Google Play, Play App Signing re-signs the app
with Google's managed key for distribution; the upload key (this keystore)
still has to stay stable, so the same rule applies — keep it safe.

## Local signed build (optional)

Create `frontend/android/keystore.properties` (gitignored) with:

```properties
storeFile=/absolute/path/to/echomind-release.keystore
storePassword=<keystore password>
keyAlias=echomind-release
keyPassword=<key password>
```

or export the `ECHOMIND_*` environment variables, then run
`./gradlew assembleRelease`.
