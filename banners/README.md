# Banners

Print and ad artwork made for the festival, one folder per banner. Not part of the website.

Each folder holds the generator script, the final image and a preview.

## shakki-2027

Finnish back-cover ad for the Shakki magazine, 17.6 × 25.5 cm at 300 dpi (2079 × 3012 px). The magazine prints the subscriber's address and barcode on the top of the page, so the top fades from white to dark blue and no content sits there.

```
node banners/shakki-2027/make.mjs
python3 banners/shakki-2027/dither.py
```

The first step needs Playwright and Pillow. It reads guest photos and texts from `src/`, so it reflects the current site content. The second step adds fine noise to the fade so it prints without visible banding. The final image was sent to the magazine as a PNG; no bleed or CMYK version has been requested yet.
