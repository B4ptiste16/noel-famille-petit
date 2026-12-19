# Unwrapped

A Christmas party game for the TV. Photos appear zoomed in or blurred, and everyone guesses who it is from their phone. It also runs a photo and video slideshow for the rest of the evening.

**Play:** https://b4ptiste16.github.io/unwrapped/

## Hosting a game

1. On the laptop, open the link and choose **Set up the game on this laptop**. Use Chrome or Edge.
2. Add the names of everyone who could be in a photo.
3. Drop in the photos and pick who each one shows. A file called `Ana beach.jpg` is matched to Ana for you.
4. Click a photo to choose what gets hidden: a close zoom or a blur, where, and how big.
5. Connect the TV, then press **Show on the TV**. The setup page shows the answers, so do steps 2 to 4 first.
6. Guests scan the QR code, type their name and play.

During the slideshow, guests scan the QR code to add their own photos. They appear next on the TV, and **Remove this one** takes the current picture out. You can turn guest photos off in the Slideshow tab.

Move the mouse to show the TV controls. Space goes to the next step.

## Scoring

- **Speed:** 1,000 points for an instant answer, falling along a logarithmic curve to 400 at the buzzer.
- **Two tries:** a second-try answer is worth half.
- **Streaks:** points are multiplied by `1 + 0.25 × log2(streak)`: ×1.25 at 2 in a row, ×1.5 at 4, ×1.75 at 8. A second-try answer keeps a streak without growing it.
- Players whose name matches the answer sit that photo out, and keep their streak.

## How it works

It is a static site with no build step and no server of its own. Photos and videos added on the laptop stay in its browser storage and are never uploaded. Photos that guests add to the slideshow travel to the laptop through the relays below, encrypted. Names, guesses and scores travel between the laptop and the phones through two free public MQTT relays (EMQX and HiveMQ), encrypted with a key derived from the room code. Everyone needs an internet connection, but not the same Wi-Fi.

Run the rule tests with `npm test`. To run it locally, serve this folder with any static web server.

Libraries in `vendor/`: [MQTT.js](https://github.com/mqttjs/MQTT.js) (MIT), [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT), [heic-to](https://github.com/hoppergee/heic-to) (LGPL-3.0).
