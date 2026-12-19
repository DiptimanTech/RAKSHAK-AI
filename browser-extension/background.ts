
const API_BASE_URL = "http://127.0.0.1:8000";

interface ScanRequest {
  action: "SCAN_URL";
  url: string;
}

interface ScanResponse {
  success: boolean;
  result?: unknown;
  error?: string;
}

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

chrome.runtime.onMessage.addListener(
  (
    message: ScanRequest,
    _sender,
    sendResponse: (response: ScanResponse) => void
  ) => {
    if (message?.action !== "SCAN_URL") {
      return false;
    }

    if (typeof message.url !== "string" || !isValidHttpUrl(message.url)) {
      sendResponse({
        success: false,
        error: "Please provide a valid HTTP or HTTPS URL."
      });
      return false;
    }

    fetch(`${API_BASE_URL}/api/v1/scan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ url: message.url })
    })
      .then(async (response) => {
        const data = await response.json();

        if (!response.ok) {
          throw new Error(
            data.detail || `Backend error: ${response.status}`
          );
        }

        sendResponse({
          success: true,
          result: data
        });
      })
      .catch((error: Error) => {
        sendResponse({
          success: false,
          error: error.message || "Unable to connect to RAKSHAK-AI backend."
        });
      });

    return true;
  }
);
