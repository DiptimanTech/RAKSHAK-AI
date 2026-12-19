
interface PageLinksResponse {
  success: boolean;
  links?: string[];
  error?: string;
}

interface ScanResponse {
  success: boolean;
  result?: unknown;
  error?: string;
}

const scanButton = document.getElementById(
  "scanButton"
) as HTMLButtonElement;

const statusElement = document.getElementById(
  "status"
) as HTMLParagraphElement;

const resultsElement = document.getElementById(
  "results"
) as HTMLDivElement;

function showStatus(message: string, type = ""): void {
  statusElement.textContent = message;
  statusElement.className = type;
}

function showResult(url: string, response: ScanResponse): void {
  const card = document.createElement("div");
  card.className = "result-card";

  const link = document.createElement("p");
  link.className = "result-url";
  link.textContent = url;

  const result = document.createElement("p");
  result.className = "result-status";

  if (response.success) {
    result.textContent = JSON.stringify(response.result, null, 2);
    result.classList.add("success");
  } else {
    result.textContent = response.error || "Scan failed.";
    result.classList.add("error");
  }

  card.append(link, result);
  resultsElement.appendChild(card);
}

async function scanCurrentPage(): Promise<void> {
  scanButton.disabled = true;
  resultsElement.replaceChildren();

  try {
    showStatus("Getting the current tab...");

    const tabs = await chrome.tabs.query({
      active: true,
      currentWindow: true
    });

    const tab = tabs[0];

    if (!tab?.id || !tab.url) {
      throw new Error("Unable to access the current tab.");
    }

    if (!tab.url.startsWith("http://") &&
        !tab.url.startsWith("https://")) {
      throw new Error("This page cannot be scanned. Open a normal website.");
    }

    showStatus("Collecting links after your request...");

    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["dist/content.js"]
    });

    const pageResponse = await chrome.tabs.sendMessage(
      tab.id,
      { action: "COLLECT_PAGE_LINKS" }
    ) as PageLinksResponse;

    if (!pageResponse.success) {
      throw new Error(pageResponse.error || "Unable to collect links.");
    }

    const links = pageResponse.links || [];

    if (links.length === 0) {
      showStatus("No links found on this page.");
      return;
    }

    showStatus(`Found ${links.length} links. Scanning...`);

    let completed = 0;

    for (const url of links) {
      const response = await chrome.runtime.sendMessage({
        action: "SCAN_URL",
        url
      }) as ScanResponse;

      showResult(url, response);

      completed++;

      showStatus(`Scanned ${completed} of ${links.length} links...`);
    }

    showStatus(
      `Finished! Processed ${completed} links.`,
      "success"
    );
  } catch (error) {
    const message = error instanceof Error
      ? error.message
      : "An unexpected error occurred.";

    showStatus(message, "error");
  } finally {
    scanButton.disabled = false;
  }
}

scanButton.addEventListener("click", scanCurrentPage);
