
interface PageLinksResponse {
  success: boolean;
  links?: string[];
  error?: string;
}

const CONTENT_SCRIPT_KEY = "__rakshakContentScriptLoaded";

const pageWindow = window as unknown as {
  [key: string]: unknown;
};

if (!pageWindow[CONTENT_SCRIPT_KEY]) {
  pageWindow[CONTENT_SCRIPT_KEY] = true;

  function collectPageLinks(): string[] {
    const anchors = document.querySelectorAll<HTMLAnchorElement>("a[href]");
    const uniqueLinks = new Set<string>();

    for (const anchor of anchors) {
      try {
        const url = new URL(anchor.href);

        if (url.protocol !== "http:" && url.protocol !== "https:") {
          continue;
        }

        uniqueLinks.add(url.href);

        if (uniqueLinks.size >= 50) {
          break;
        }
      } catch {
        continue;
      }
    }

    return Array.from(uniqueLinks);
  }

  chrome.runtime.onMessage.addListener(
    (
      message: { action?: string },
      _sender,
      sendResponse: (response: PageLinksResponse) => void
    ) => {
      if (message?.action !== "COLLECT_PAGE_LINKS") {
        return false;
      }

      sendResponse({
        success: true,
        links: collectPageLinks()
      });

      return false;
    }
  );
}
