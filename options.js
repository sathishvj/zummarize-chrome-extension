document.addEventListener("DOMContentLoaded", async () => {
  const apiKeyInput = document.getElementById("apiKey");
  const toggleApiKeyButton = document.getElementById("toggleApiKeyVisibility");
  const fontSizeInput = document.getElementById("fontSize");
  const patternContainer = document.getElementById("patternContainer");
  const addPatternButton = document.getElementById("addPattern");
  const exportPatternsButton = document.getElementById("exportPatternsButton");
  const importPatternsButton = document.getElementById("importPatternsButton");
  const importFileInput = document.getElementById("importFile");
  const saveButton = document.getElementById("saveButton");
  const statusElement = document.getElementById("status");
  const summarizerStatusSection = document.getElementById("summarizerStatusSection");
  const summarizerOptions = document.getElementById("summarizerOptions");
  const summaryTypeSelect = document.getElementById("summaryType");
  const summaryLengthSelect = document.getElementById("summaryLength");
  const timeSavedSection = document.getElementById("timeSavedSection");
  const timeSavedInfoBox = document.getElementById("timeSavedInfoBox");

  const getChromeVersion = () => {
    const match = navigator.userAgent.match(/Chrome\/(\d+)/);
    return match ? parseInt(match[1], 10) : 0;
  };

  const updateSummarizerStatus = (status, message) => {
    summarizerStatusSection.className = `status-section status-${status}`;
    summarizerStatusSection.innerHTML = message;
  };

  const summarizerUI = {
    onApiStatusUpdate: (status, text) => {
      // This is handled by onModelStatusUpdate
    },
    onModelStatusUpdate: (text) => {
      const status = api.getModelStatus();
      let message = text;
      if (status === "available") {
        summarizerOptions.style.display = "block";
        summarizerStatusSection.style.display = "none";
      } else {
        summarizerStatusSection.style.display = "block";
        if (status === "downloadable") {
          message += ' <button id="downloadModelButton" style="margin: 3px;">Download Summarizer Model</button>';
          updateSummarizerStatus(status, message);
          document.getElementById("downloadModelButton").addEventListener("click", () => {
            api.createSummarizer();
          });
        } else if (status === "unavailable") {
          const chromeVersion = getChromeVersion();
          if (chromeVersion < 138) {
            message = "Summarizer API requires Chrome version 138 or higher.";
          } else {
            message = "Summarizer API is unavailable. Please check hardware requirements.";
          }
          updateSummarizerStatus(status, message);
        } else {
          updateSummarizerStatus(status, message);
        }
      }
    },
    onProgressUpdate: (percentage) => {
      updateSummarizerStatus("downloading", `Downloading model: ${percentage.toFixed(2)}%`);
    },
  };

  const api = new SummarizerAPI(summarizerUI);
  api.checkApiAndModel();

  const showStatus = (message, type) => {
    statusElement.textContent = message;
    statusElement.className = `status ${type}`;
    // statusElement.style.display = "inline-block";
    statusElement.style.fontSize = "14px";

    setTimeout(() => {
      statusElement.textContent = "";
      statusElement.className = "status";
    }, 3000);
  };

  const sortPatterns = (patterns) => {
    return patterns.sort((a, b) => {
      const cleanA = a.replace(/^(https?:\/\/)?(www\.)?/, "");
      const cleanB = b.replace(/^(https?:\/\/)?(www\.)?/, "");
      return cleanA.localeCompare(cleanB);
    });
  };

  const saveSettings = async () => {
    const apiKey = apiKeyInput.value.trim();
    const fontSize = parseInt(fontSizeInput.value, 10);
    const patterns = Array.from(document.querySelectorAll(".pattern-input"))
      .map((input) => input.value.trim())
      .filter(Boolean);
    const summaryType = summaryTypeSelect.value;
    const summaryLength = summaryLengthSelect.value;

    try {
      await chrome.storage.sync.set({
        apiKey,
        urlPatterns: sortPatterns(patterns),
        fontSize,
        summaryType,
        summaryLength,
      });
      showStatus("Settings saved!", "success");
    } catch (error) {
      showStatus("Error saving settings", "error");
    }
  };

  const createPatternRow = (pattern = "") => {
    const row = document.createElement("div");
    row.className = "pattern-row";

    const input = document.createElement("input");
    input.type = "text";
    input.className = "pattern-input";
    input.value = pattern;
    input.placeholder = "Enter URL prefix (e.g., https://example.com/blog/)";
    input.addEventListener("input", saveSettings);

    const removeBtn = document.createElement("button");
    removeBtn.className = "remove-pattern trim-button";
    removeBtn.textContent = "X";
    removeBtn.title = "Remove pattern";
    removeBtn.onclick = () => {
      row.remove();
      saveSettings();
    };

    const domainOnlyBtn = document.createElement("button");
    domainOnlyBtn.className = "domain-only trim-button";
    domainOnlyBtn.innerHTML = "&#x2702;";
    domainOnlyBtn.title = "Trim to domain only";
    domainOnlyBtn.onclick = () => {
      try {
        const url = new URL(input.value);
        input.value = `${url.protocol}//${url.hostname}/`;
        saveSettings();
      } catch (e) {
        console.warn(`Invalid URL for domain extraction: ${input.value}`);
      }
    };

    row.appendChild(input);
    row.appendChild(domainOnlyBtn);
    row.appendChild(removeBtn);
    return row;
  };

  const { apiKey, urlPatterns = [], fontSize, summaryType, summaryLength } = await chrome.storage.sync.get([
    "apiKey",
    "urlPatterns",
    "fontSize",
    "summaryType",
    "summaryLength",
  ]);

  const { totalInputChars = 0, totalSummaryChars = 0 } = await chrome.storage.local.get([
    "totalInputChars",
    "totalSummaryChars",
  ]);

  const charDiff = totalInputChars - totalSummaryChars;
  if (charDiff > 1000) {
    const hoursSaved = (charDiff / (250 * 6)) / 60;
    const roundedHours = hoursSaved < 1 ? hoursSaved.toFixed(2) : Math.floor(hoursSaved);
    timeSavedSection.innerHTML = `<strong>${roundedHours}+ hours</strong> saved! <span id="timeSavedInfoIcon" class="info-icon">?</span>`;

    const infoIcon = document.getElementById("timeSavedInfoIcon");
    infoIcon.addEventListener("click", () => {
      timeSavedInfoBox.style.display = timeSavedInfoBox.style.display === "block" ? "none" : "block";
    });
  }

  if (apiKey) {
    apiKeyInput.value = apiKey;
    apiKeyInput.type = "password";
    toggleApiKeyButton.textContent = "Show";
  } else {
    apiKeyInput.type = "text";
    toggleApiKeyButton.textContent = "Hide";
  }

  toggleApiKeyButton.addEventListener("click", () => {
    const isPassword = apiKeyInput.type === "password";
    apiKeyInput.type = isPassword ? "text" : "password";
    toggleApiKeyButton.textContent = isPassword ? "Hide" : "Show";
  });

  fontSizeInput.value = fontSize || 14;
  fontSizeInput.addEventListener("change", saveSettings);

  summaryTypeSelect.value = summaryType || "key-points";
  summaryLengthSelect.value = summaryLength || "medium";

  summaryTypeSelect.addEventListener("change", saveSettings);
  summaryLengthSelect.addEventListener("change", saveSettings);

  urlPatterns.forEach((pattern) => {
    patternContainer.appendChild(createPatternRow(pattern));
  });

  addPatternButton.addEventListener("click", () => {
    patternContainer.prepend(createPatternRow());
  });

  importPatternsButton.addEventListener("click", () => {
    importFileInput.click();
  });

  exportPatternsButton.addEventListener("click", () => {
    const patterns = Array.from(document.querySelectorAll(".pattern-input"))
      .map((input) => input.value.trim())
      .filter(Boolean);

    if (patterns.length === 0) {
      showStatus("No patterns to export.", "error");
      return;
    }

    const blob = new Blob([JSON.stringify(patterns, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "zummarizer-patterns.json";
    a.click();
    URL.revokeObjectURL(url);
    showStatus("Patterns exported successfully!", "success");
  });

  importFileInput.addEventListener("change", async (event) => {
    const file = event.target.files[0];
    if (!file) return;

    try {
      const importedPatterns = JSON.parse(await file.text());
      if (!Array.isArray(importedPatterns) || !importedPatterns.every((p) => typeof p === "string")) {
        throw new Error("Invalid file format.");
      }

      const currentPatterns = Array.from(document.querySelectorAll(".pattern-input"))
        .map((input) => input.value.trim())
        .filter(Boolean);

      const combinedPatterns = [...new Set([...currentPatterns, ...importedPatterns])];

      patternContainer.innerHTML = "";
      combinedPatterns.forEach((pattern) => patternContainer.appendChild(createPatternRow(pattern)));
      await saveSettings();
      showStatus("Patterns imported successfully!", "success");
    } catch (error) {
      showStatus(`Error importing patterns: ${error.message}`, "error");
    }
    importFileInput.value = "";
  });

  saveButton.addEventListener("click", saveSettings);
});
