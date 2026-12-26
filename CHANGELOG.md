# Changelog

## [0.6.0](https://github.com/allixsenos/tacky/compare/v0.5.0...v0.6.0) (2026-12-26)


### Features

* 58 frames for Christmas, holidays and life events, in a frame picker with groups ([4e380f0](https://github.com/allixsenos/tacky/commit/4e380f0f59e661d9c65096724f54336d56d40997))
* a frame with Santa's sleigh and reindeer, for name tags on gifts ([b2a8703](https://github.com/allixsenos/tacky/commit/b2a87031b0eed3665ad2c0553a6aacdccc825b4a))

## [0.5.0](https://github.com/allixsenos/tacky/compare/v0.4.0...v0.5.0) (2026-12-24)


### Features

* a version adapted for the Mac App Store ([9d426e2](https://github.com/allixsenos/tacky/commit/9d426e24d0b26da3a9a8ae03b7a16865a349daf6))

## [0.4.0](https://github.com/allixsenos/tacky/compare/v0.3.0...v0.4.0) (2026-12-24)


### Features

* a Connect printer screen that says what works where you are, and takes network printers ([7db4f4b](https://github.com/allixsenos/tacky/commit/7db4f4bb7abb83e9c753a807951ad3e811425c68))
* the Mac app is signed and notarized, so macOS opens it without a warning ([808c091](https://github.com/allixsenos/tacky/commit/808c0914f12e7125ae3d11215469719beda4034d))

## [0.3.0](https://github.com/allixsenos/tacky/compare/v0.2.0...v0.3.0) (2026-12-24)


### Features

* count usage with Umami, and explain it in a privacy policy ([83c4a63](https://github.com/allixsenos/tacky/commit/83c4a63c8d5c9aaaceadd7b33451b2571722703c))
* move the line between two blocks with the arrow keys ([f229d4d](https://github.com/allixsenos/tacky/commit/f229d4d39046fd5fc2f0aabdad663fe2c2b1483c))
* new phone layout, with Save PDF and Print always in reach at the bottom ([d2f317a](https://github.com/allixsenos/tacky/commit/d2f317ab7f72eb3b66b64197e390c571d0bcbfff))
* show the release date next to the version ([77ef2a4](https://github.com/allixsenos/tacky/commit/77ef2a40e6de07bb46894682a928eae3527c59fb))
* show the version in the sidebar, with the changelog behind it ([5022eac](https://github.com/allixsenos/tacky/commit/5022eac383d84d4210d1a9b7dc5abc0dc63734af))


### Bug Fixes

* a network printer that stops taking data no longer blocks later prints ([f229d4d](https://github.com/allixsenos/tacky/commit/f229d4d39046fd5fc2f0aabdad663fe2c2b1483c))
* a QR code keeps its full white border next to a picture, a frame or a negative block ([f229d4d](https://github.com/allixsenos/tacky/commit/f229d4d39046fd5fc2f0aabdad663fe2c2b1483c))
* importing a backup never changes your texts, and never replaces a saved label without asking ([f229d4d](https://github.com/allixsenos/tacky/commit/f229d4d39046fd5fc2f0aabdad663fe2c2b1483c))
* never lose work when two windows save at once, or when you close Tacky right after a change ([f229d4d](https://github.com/allixsenos/tacky/commit/f229d4d39046fd5fc2f0aabdad663fe2c2b1483c))
* never print when the printer does not say which roll is loaded, or takes only a part of the label ([f229d4d](https://github.com/allixsenos/tacky/commit/f229d4d39046fd5fc2f0aabdad663fe2c2b1483c))
* other websites can no longer reach your copy of Tacky through a domain name, or show it inside their own page. If you gave Tacky a domain name, put it in LABEL_HOSTS ([f229d4d](https://github.com/allixsenos/tacky/commit/f229d4d39046fd5fc2f0aabdad663fe2c2b1483c))
* print on the printer you picked, when the browser knows more than one ([f229d4d](https://github.com/allixsenos/tacky/commit/f229d4d39046fd5fc2f0aabdad663fe2c2b1483c))
* show an open cover and other printer problems instead of "ready" ([f229d4d](https://github.com/allixsenos/tacky/commit/f229d4d39046fd5fc2f0aabdad663fe2c2b1483c))

## [0.2.0](https://github.com/allixsenos/tacky/compare/v0.1.2...v0.2.0) (2026-12-24)


### Features

* publish a container image and a Mac app with each release ([bde51ee](https://github.com/allixsenos/tacky/commit/bde51eed5f1af9fadcf5ba3dcdb68820b8d375cd))

## 0.1.0 (2026-12-24)

The first version. It went up on the web without a formal release.

### Making labels

* Labels are made of text, QR code and picture blocks. Click **+** on any side of a block to add another, drag the line between two blocks to resize them, or drag a block somewhere else.
* The preview shows the exact dots that get printed.
* Works with 12 Brother DK rolls, die-cut and continuous.
* 33 fonts are included, and you can use the ones on your computer too.
* Text grows to fill its block unless you pick a size.
* There are 23 frames, including hearts, vines and a hexagon.
* Print white on black: just the text, one block or the whole label.
* QR codes can have a caption.
* When you pick a font or a frame, you see it on your own label.

### Saving

* Undo goes back 200 steps and still works after you close the page.
* Saved labels show up as thumbnails.
* Export everything to one file and import it in another browser.

### Printing

* Chrome and Edge can print to a USB printer straight from the page.
* The server version and the Mac app can also print to a network printer.
* Over USB, Tacky checks which roll is loaded, then waits for each copy to finish before it sends the next.
* For any other printer, save a PDF.

### Running it

* Tacky runs as a web page, in a container or as a Mac app.
* The page reloads itself when there's a new version.
* The look is borrowed from [Slopstrap](https://slopstrap.mikelacher.com).
