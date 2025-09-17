chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === "install") {
    const defaultUrlPatterns = [
      "https://www.bloomberg.com/",
      "https://www.nationalgeographic.com/",
      "https://www.nature.com/",
      "https://www.snopes.com/",
    ];
    chrome.storage.sync.set({ urlPatterns: defaultUrlPatterns, fontSize: 14 });
  }

  chrome.contextMenus.create({
    id: "addSite",
    title: "Add site to auto-summarize list",
    contexts: ["page"],
    documentUrlPatterns: ["http://*/*", "https://*/*"],
  });

  chrome.contextMenus.create({
    id: "summarizeSelection",
    title: "Zummarize Selection",
    contexts: ["selection"],
  });

  chrome.contextMenus.create({
    id: "summarizePage",
    title: "Zummarize Page",
    contexts: ["page"],
    documentUrlPatterns: ["http://*/*", "https://*/*"],
  });
});

const sortPatterns = (patterns) => {
  return patterns.sort((a, b) => {
    const cleanA = a.replace(/^(https?:\/\/)?(www\.)?/, "");
    const cleanB = b.replace(/^(https?:\/\/)?(www\.)?/, "");
    return cleanA.localeCompare(cleanB);
  });
};

async function isSummarizerAvailable() {
  if (!("Summarizer" in self)) {
    return false;
  }
  try {
    const availability = await Summarizer.availability();
    return availability === 'available';
  } catch (error) {
    console.error("Error checking summarizer availability:", error);
    return false;
  }
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === "addSite") {
    const { urlPatterns = [] } = await chrome.storage.sync.get(["urlPatterns"]);
    const newUrl = new URL(tab.url).origin + "/";
    if (!urlPatterns.includes(newUrl)) {
      urlPatterns.push(newUrl);
      const sortedPatterns = sortPatterns(urlPatterns);
      await chrome.storage.sync.set({ urlPatterns: sortedPatterns });
    }

    // Focus or create the options page
    const optionsUrl = chrome.runtime.getURL("options.html");
    const tabs = await chrome.tabs.query({ url: optionsUrl });
    if (tabs.length > 0) {
      const optionsTab = tabs[0];
      await chrome.tabs.update(optionsTab.id, { active: true });
      await chrome.windows.update(optionsTab.windowId, { focused: true });
      chrome.tabs.reload(optionsTab.id);
    } else {
      chrome.tabs.create({ url: optionsUrl });
    }
  } else if (info.menuItemId === "summarizeSelection") {
    if (!(await isSummarizerAvailable())) {
      chrome.runtime.openOptionsPage();
      return;
    }
    summarizeContentWithBuiltInAI(info.selectionText, tab.id, tab.url);
  } else if (info.menuItemId === "summarizePage") {
    if (!(await isSummarizerAvailable())) {
      chrome.runtime.openOptionsPage();
      return;
    }
    const [result] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: getPageContent,
    });
    const pageContent = result.result;
    summarizeContentWithBuiltInAI(pageContent, tab.id, tab.url);
  }
});

// Listen for keyboard shortcuts
chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command === "summarize-page-shortcut") {
    if (!(await isSummarizerAvailable())) {
      chrome.runtime.openOptionsPage();
      return;
    }
    // Ensure the tab is active and has a supported URL before proceeding
    if (
      tab &&
      tab.id &&
      tab.url &&
      (tab.url.startsWith("http://") || tab.url.startsWith("https://"))
    ) {
      const [result] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: getPageContent,
      });
      const pageContent = result.result;
      summarizeContentWithBuiltInAI(pageContent, tab.id, tab.url);
    }
  }
});

// Listen for clicks on the extension's icon (action)
chrome.action.onClicked.addListener((tab) => {
  // Open the extension's options page
  chrome.runtime.openOptionsPage();
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  // Only proceed if the URL has changed and the page has finished loading
  if (changeInfo.status === "complete" && tab.url) {
    const { urlPatterns = [] } = await chrome.storage.sync.get(["urlPatterns"]);

    // Check if the URL matches any pattern
    if (urlPatterns.some((pattern) => tab.url.startsWith(pattern))) {
      if (!(await isSummarizerAvailable())) {
        chrome.runtime.openOptionsPage();
        return;
      }
      // Add a small delay to ensure page is fully loaded
      setTimeout(async () => {
        try {
          const [result] = await chrome.scripting.executeScript({
            target: { tabId: tabId },
            func: getPageContent,
          });
          const pageContent = result.result;
          summarizeContentWithBuiltInAI(pageContent, tabId, tab.url);
        } catch (error) {
          console.error("Error executing script:", error);
        }
      }, 1000);
    }
  }
});

const getPageContent = () => {
  // Get main content, prioritizing article or main content
  const article = document.querySelector("article");
  const main = document.querySelector("main");

  let content = "";
  if (article) {
    content = article.innerText;
  } else if (main) {
    content = main.innerText;
  } else {
    // Exclude common non-content elements
    const excludeSelectors = [
      "header",
      "footer",
      "nav",
      "style",
      "script",
      "noscript",
      ".ads",
      "#ads",
      ".advertisement",
      ".navigation",
      ".menu",
    ];
    const elements = document.body.cloneNode(true);
    excludeSelectors.forEach((selector) => {
      elements.querySelectorAll(selector).forEach((node) => node.remove());
    });
    content = elements.innerText;
  }

  return content.trim();
};

const summarizeContentWithBuiltInAI = async (text, tabId, tabUrl) => {
  const { fontSize, summaryType, summaryLength } = await chrome.storage.sync.get([
    "fontSize",
    "summaryType",
    "summaryLength",
  ]);

  chrome.scripting.executeScript({
    target: { tabId: tabId },
    func: showSummaryOverlay,
    args: ["", fontSize || 16, tabUrl, false],
  });
  const summarizer = await Summarizer.create();
  const summary = await summarizer.summarize(text, {
    type: summaryType || "key-points",
    length: summaryLength || "medium",
  });

  // Track character counts
  const { totalInputChars = 0, totalSummaryChars = 0 } = await chrome.storage.local.get([
    "totalInputChars",
    "totalSummaryChars",
  ]);
  await chrome.storage.local.set({
    totalInputChars: totalInputChars + text.length,
    totalSummaryChars: totalSummaryChars + summary.length,
  });
  chrome.scripting.executeScript({
    target: { tabId: tabId },
    func: showSummaryOverlay,
    args: [summary, fontSize || 16, tabUrl, true, summaryType || "key-points"],
  });
};

const summarizeContent = async (text, tabId, tabUrl) => {
  try {
    const { apiKey, displayMode, fontSize } = await chrome.storage.sync.get([
      "apiKey",
      "displayMode",
      "fontSize",
    ]);
    if (!apiKey) {
      chrome.runtime.openOptionsPage();
      return;
    }

    // Show "Zummarizing..." message in overlay if that's the display mode
    if (displayMode === "overlay") {
      chrome.scripting.executeScript({
        target: { tabId: tabId },
        func: showSummaryOverlay,
        args: ["", fontSize || 16, tabUrl, false],
      });
    }

    const model = "gemini-2.0-flash";
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              {
                text: `Please provide a concise summary of the following text: ${text}`,
              },
            ],
          },
        ],
      }),
    });

    const data = await response.json();
    const summary = data.candidates[0].content.parts[0].text;

    if (displayMode === "overlay") {
      chrome.scripting.executeScript({
        target: { tabId: tabId },
        func: showSummaryOverlay,
        args: [summary, fontSize || 16, tabUrl, true],
      });
    }
  } catch (error) {
    console.error("Error:", error);
  }
};

const showSummaryOverlay = (
  summary,
  initialFontSize,
  url,
  isFinalSummary,
  summaryType
) => {
  const overlayId = "zummarize-summary-overlay";
  let overlay = document.getElementById(overlayId);
  let currentFontSize = initialFontSize;

  const updateFontSize = (size) => {
    const content = overlay.querySelector(".summary-content");
    content.style.fontSize = `${size}px`;

    const decreaseButton = overlay.querySelector(".summary-font-decrease");
    const increaseButton = overlay.querySelector(".summary-font-increase");

    if (decreaseButton) decreaseButton.disabled = size <= 6;
    if (increaseButton) increaseButton.disabled = size >= 48;
  };

  if (!overlay) {
    if (!document.body.dataset.originalPaddingTop) {
      document.body.dataset.originalPaddingTop = document.body.style.paddingTop;
    }

    overlay = document.createElement("div");
    overlay.id = overlayId;
    overlay.className = "summary-overlay";
    overlay.innerHTML = `
      <div class="summary-title">Zummarize</div>
      <div class="summary-content"></div>
      <div class="summary-button-container"></div>
    `;
    document.body.insertBefore(overlay, document.body.firstChild);
  }

  const title = overlay.querySelector(".summary-title");
  const content = overlay.querySelector(".summary-content");
  const buttonContainer = overlay.querySelector(".summary-button-container");

  if (isFinalSummary) {
    title.classList.remove("animated");
    if (summaryType === "key-points") {
      content.innerHTML = summary
        .split("*")
        .filter((s) => s.trim())
        .map((s) => `<div>* ${s.trim()}</div>`)
        .join("");
    } else {
      content.textContent = summary;
    }
    buttonContainer.innerHTML = "";

    const decreaseButton = document.createElement("button");
    decreaseButton.className = "summary-font-decrease";
    decreaseButton.textContent = "A-";
    decreaseButton.addEventListener("click", () => {
      if (currentFontSize > 6) {
        currentFontSize -= 4
          ;
        updateFontSize(currentFontSize);
      }
    });
    buttonContainer.appendChild(decreaseButton);

    const increaseButton = document.createElement("button");
    increaseButton.className = "summary-font-increase";
    increaseButton.textContent = "A+";
    increaseButton.addEventListener("click", () => {
      if (currentFontSize < 48) {
        currentFontSize += 4;
        updateFontSize(currentFontSize);
      }
    });
    buttonContainer.appendChild(increaseButton);

    const shareButton = document.createElement("button");
    shareButton.className = "summary-share";
    shareButton.textContent = "Share";
    shareButton.addEventListener("click", () => {
      navigator.clipboard.writeText(`${summary}\n\nSource: ${url}`);
      shareButton.textContent = "Copied!";
      setTimeout(() => {
        shareButton.textContent = "Share";
      }, 2000);
    });
    buttonContainer.appendChild(shareButton);

    const copyButton = document.createElement("button");
    copyButton.className = "summary-copy";
    copyButton.textContent = "Copy";
    copyButton.addEventListener("click", () => {
      navigator.clipboard.writeText(summary);
      copyButton.textContent = "Copied!";
      setTimeout(() => {
        copyButton.textContent = "Copy";
      }, 2000);
    });
    buttonContainer.appendChild(copyButton);
  } else {
    title.classList.add("animated");
    content.textContent = "";
    buttonContainer.innerHTML = "";
  }

  updateFontSize(currentFontSize);

  const closeButton = document.createElement("button");
  closeButton.className = "summary-close";
  closeButton.textContent = "X Close";
  closeButton.addEventListener("click", () => {
    overlay.remove();
    document.body.style.paddingTop = document.body.dataset.originalPaddingTop || "";
    delete document.body.dataset.originalPaddingTop;
  });
  buttonContainer.appendChild(closeButton);

  setTimeout(() => {
    document.body.style.paddingTop = `${overlay.offsetHeight}px`;
  }, 0);
};

