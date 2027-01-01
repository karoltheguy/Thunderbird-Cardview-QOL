// `browser` is the WebExtension API object, provided by Thunderbird at
// runtime. Declaring it keeps ESLint (and so Codacy) from reporting every use
// as an undefined variable.
/* global browser */

const DEFAULT_SETTINGS = {
  showDeleteButton: true,
  showFavoriteStar: true,
  showReadIndicator: true,
  readIndicatorColor: "#0078d4",
};

const HEX_COLOR_PATTERN = /^#[\da-fA-F]{6}$/;

// Guards against an arbitrary stored string breaking out of the generated
// stylesheet. Falls back to the default for anything not a 6-digit hex.
function normalizeHexColor(value) {
  return typeof value === "string" && HEX_COLOR_PATTERN.test(value)
    ? value
    : DEFAULT_SETTINGS.readIndicatorColor;
}

const toggles = document.querySelectorAll(".toggle-input[data-key]");
const statusBar = document.getElementById("status-bar");
const versionLabel = document.getElementById("version-label");
const colorIndicator = document.getElementById("color-indicator");
const colorIndicatorHex = document.getElementById("color-indicator-hex");

// The markup carries the English text, so a missing translation leaves it as is.
function translatePage() {
  for (const element of document.querySelectorAll("[data-i18n]")) {
    const message = browser.i18n.getMessage(element.dataset.i18n);
    if (message) element.textContent = message;
  }
  for (const element of document.querySelectorAll("[data-i18n-aria-label]")) {
    const message = browser.i18n.getMessage(element.dataset.i18nAriaLabel);
    if (message) element.setAttribute("aria-label", message);
  }
  // Names the language actually shown, which is English for any UI language
  // without a translation.
  document.documentElement.lang = browser.i18n.getMessage("htmlLang") || "en";
}

translatePage();

// Show extension version
if (typeof browser !== "undefined" && browser.runtime?.getManifest) {
  const manifest = browser.runtime.getManifest();
  if (manifest?.version) {
    versionLabel.textContent = `v${manifest.version}`;
  }
}

// Tracks the last known-valid stored color, used to revert the text field
// if the user types something invalid.
let lastValidReadIndicatorColor = DEFAULT_SETTINGS.readIndicatorColor;

// role="switch" requires an explicit aria-checked, so it has to be mirrored
// from the checkbox state everywhere that state can change.
function syncAriaChecked(toggle) {
  toggle.setAttribute("aria-checked", String(toggle.checked));
}

// Load saved settings and populate toggles
async function loadSettings() {
  const stored = await browser.storage.local.get(DEFAULT_SETTINGS);
  // A Map lookup avoids a dynamic property read on an object built from
  // stored data.
  const storedEntries = new Map(Object.entries(stored));
  for (const toggle of toggles) {
    const key = toggle.dataset.key;
    if (storedEntries.has(key)) {
      toggle.checked = storedEntries.get(key);
    }
    syncAriaChecked(toggle);
  }

  lastValidReadIndicatorColor = normalizeHexColor(stored.readIndicatorColor);
  colorIndicator.value = lastValidReadIndicatorColor;
  colorIndicatorHex.value = lastValidReadIndicatorColor;
}

// Save a single key when a toggle changes
async function onToggleChange(event) {
  const key = event.target.dataset.key;
  const value = event.target.checked;
  syncAriaChecked(event.target);
  try {
    await browser.storage.local.set({ [key]: value });
    flashSaved();
  } catch (error) {
    showError("saving a toggle failed", error);
  }
}

function flashSaved() {
  statusBar.textContent = browser.i18n.getMessage("statusSaved");
  // A later successful save clears a stale load error, otherwise the two
  // colours fight over the same element.
  statusBar.classList.remove("error");
  statusBar.classList.add("saved");
  clearTimeout(statusBar._timer);
  statusBar._timer = setTimeout(() => {
    statusBar.textContent = "";
    statusBar.classList.remove("saved");
  }, 2000);
}

// A failed save must not leave the "✓ Saved" flash on screen implying it worked.
function showError(message, error) {
  console.error(`CardviewQOL: ${message}`, error);
  clearTimeout(statusBar._timer);
  statusBar.textContent = browser.i18n.getMessage("statusSaveError");
  statusBar.classList.remove("saved");
  statusBar.classList.add("error");
}

// Color picker (dragging) → live preview in the text field only, no persist
function onColorPickerPreview(event) {
  const value = event.target.value;
  colorIndicatorHex.value = value;
}

// Color picker (committed) → mirror into the text field and persist
async function onColorPickerCommit(event) {
  const value = event.target.value;
  colorIndicatorHex.value = value;
  lastValidReadIndicatorColor = value;
  try {
    await browser.storage.local.set({ readIndicatorColor: value });
    flashSaved();
  } catch (error) {
    showError("saving the indicator colour failed", error);
  }
}

// Text field → validate, persist and mirror into the picker; revert if invalid
async function onColorHexChange(event) {
  const value = event.target.value;
  if (HEX_COLOR_PATTERN.test(value)) {
    lastValidReadIndicatorColor = value;
    colorIndicator.value = value;
    try {
      await browser.storage.local.set({ readIndicatorColor: value });
      flashSaved();
    } catch (error) {
      showError("saving the indicator colour failed", error);
    }
  } else {
    colorIndicatorHex.value = lastValidReadIndicatorColor;
  }
}

// Wire up listeners
for (const toggle of toggles) {
  toggle.addEventListener("change", onToggleChange);
}
colorIndicator.addEventListener("input", onColorPickerPreview);
colorIndicator.addEventListener("change", onColorPickerCommit);
colorIndicatorHex.addEventListener("change", onColorHexChange);

// NOSONAR on the reporting line: S7785 wants top-level await, but options.html
// loads this with a plain <script src>, where top-level await is a syntax error.
loadSettings().catch((error) => { // NOSONAR
  console.error("CardviewQOL: loading settings failed", error);
  statusBar.textContent = browser.i18n.getMessage("statusLoadError");
  statusBar.classList.add("error");
});
