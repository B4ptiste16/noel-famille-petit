# Noël Famille Petit

A Christmas party game for the TV. Blurred photos appear, and everyone guesses who it is from their phone. It also runs a photo and video slideshow for the rest of the evening.

**Play:** https://b4ptiste16.github.io/noel-famille-petit/

## Hosting a game

1. On the laptop, open the private host link in Chrome or Edge. It loads the photos.
2. Add everyone's names, then pick who is in each photo and type the town. The town appears with the answer.
3. Connect the TV, then press **Show on the TV**. The setup page shows the answers, so do this last.
4. Guests scan the QR code, type their name and play.
5. In the lobby, click a name to choose who leads the game. That person's phone gets a button to start, show the answer and go to the next photo. Nothing moves on until they press it, so there is time to hear the story behind each photo. Space on the laptop does the same.

During the slideshow, guests scan the QR code to add their own photos. They appear next on the TV, and **Remove this one** takes the current picture out. You can turn guest photos off in the Slideshow tab.

Move the mouse to show the TV controls. Space goes to the next step.

## Photos

Every photo has two versions: blurred for the question, and clear for the reveal. They are published together as one encrypted file, `data/photos.bin`, and only the host link contains the key. To build it:

1. Put the pictures in `private/originals/`. The `private/` folder is never committed.
2. Run `python tools/blur.py`. It blurs the whole picture, or just the areas listed in `private/photos.json`.
3. Run `node tools/pack.mjs`, which prints the host link.

Pictures for the slideshow go in `private/slides/`. The same two commands publish them as `data/slides.bin`, and the host link loads them next to the guests' uploads.

Names and answers can be filled in on the setup page. They are saved on that laptop, and stay when photos are added later.

## Scoring

- **Speed:** 1,000 points for an instant answer, falling along a logarithmic curve to 400 at the buzzer.
- **Two tries:** a second-try answer is worth half.
- **Streaks:** points are multiplied by `1 + 0.25 × log2(streak)`: ×1.25 at 2 in a row, ×1.5 at 4, ×1.75 at 8. A second-try answer keeps a streak without growing it.
- Players whose name matches the answer sit that photo out, and keep their streak.

## How it works

It is a static site with no build step and no server of its own. Slideshow files added on the laptop stay in its browser storage and are never uploaded. Photos that guests add to the slideshow travel to the laptop through the relays below, encrypted. Names, guesses and scores travel between the laptop and the phones through two free public MQTT relays (EMQX and HiveMQ), encrypted with a key derived from the room code. Everyone needs an internet connection, but not the same Wi-Fi.

Run the rule tests with `npm test`. To run it locally, serve this folder with any static web server.

After changing anything in `js/` or `css/`, run `npm run stamp` so that browsers load the new files at once.

Libraries in `vendor/`: [MQTT.js](https://github.com/mqttjs/MQTT.js) (MIT), [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT), [heic-to](https://github.com/hoppergee/heic-to) (LGPL-3.0).
