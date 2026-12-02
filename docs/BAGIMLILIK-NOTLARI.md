# Bağımlılık notları

- **@sentry/nextjs `^11.21.0`:** açık erişim sürümünde `tests/unit/sentry-event-flow.test.ts` 11.12+ davranışına
  (SDK `request_path` sorgusunu kendisi atar) göre yazıldı; `main`'deki `~11.6.0` sabitlemesi bu dalda gerekmiyor. (2026-12-01)
- **firebase 13:** açık erişim sürümünde Firebase yok; `firebase-13` dalı yalnız eski (Firebase'li) sürüm içindi.
