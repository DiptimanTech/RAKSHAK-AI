
import logging
import re
from datetime import datetime
from html.parser import HTMLParser
from typing import Optional
from urllib.parse import parse_qs, urljoin, urlparse

import httpx

logger = logging.getLogger(__name__)

CERT_IN_BASE_URL = "https://www.cert-in.org.in"

REQUEST_HEADERS = {
    "User-Agent": "Mozilla/5.0 (compatible; RAKSHAK-AI/1.0)"
}


class AdvisoryListParser(HTMLParser):
    """Extract advisory IDs and links from CERT-In's listing page."""

    def __init__(self):
        super().__init__()
        self.current_href = None
        self.current_text = []
        self.advisories = []

    def handle_starttag(self, tag, attrs):
        if tag.lower() == "a":
            self.current_href = dict(attrs).get("href")
            self.current_text = []

    def handle_data(self, data):
        if self.current_href is not None:
            self.current_text.append(data.strip())

    def handle_endtag(self, tag):
        if tag.lower() != "a" or self.current_href is None:
            return

        href = self.current_href
        title = " ".join(
            part for part in self.current_text if part
        ).strip()

        query = parse_qs(urlparse(href).query)
        advisory_id = query.get("VLCODE", [None])[0]

        if advisory_id and re.fullmatch(
            r"CIAD-\d{4}-\d+",
            advisory_id
        ):
            self.advisories.append({
                "id": advisory_id,
                "title": title,
                "href": href
            })

        self.current_href = None
        self.current_text = []


class AdvisoryDetailParser(HTMLParser):
    """Extract title and original issue date from an advisory page."""

    def __init__(self):
        super().__init__()
        self.in_heading = False
        self.in_content_span = False
        self.in_date_paragraph = False

        self.heading_parts = []
        self.title_parts = []
        self.date_parts = []

    def handle_starttag(self, tag, attrs):
        attributes = dict(attrs)
        classes = attributes.get("class", "").split()

        if tag.lower() == "h2":
            self.in_heading = True

        elif tag.lower() == "span" and "contentTD" in classes:
            self.in_content_span = True

        elif tag.lower() == "p" and "red" in classes:
            self.in_date_paragraph = True

    def handle_data(self, data):
        if self.in_heading:
            self.heading_parts.append(data.strip())

        if self.in_content_span:
            self.title_parts.append(data.strip())

        if self.in_date_paragraph:
            self.date_parts.append(data.strip())

    def handle_endtag(self, tag):
        tag = tag.lower()

        if tag == "h2":
            self.in_heading = False

        elif tag == "span":
            self.in_content_span = False

        elif tag == "p":
            self.in_date_paragraph = False

    def get_details(self):
        heading = " ".join(
            part for part in self.heading_parts if part
        )

        title = " ".join(
            part for part in self.title_parts if part
        )

        date_text = " ".join(
            part for part in self.date_parts if part
        )

        date_match = re.search(
            r"Original Issue Date:\s*(.*?)(?:Last Updated|$)",
            date_text,
            re.IGNORECASE
        )

        publication_date = None

        if date_match:
            publication_date = date_match.group(1).strip()

        return {
            "advisory_heading": heading,
            "title": title,
            "publication_date": publication_date
        }


class NewsService:
    """Retrieve official cyber-security advisories from CERT-In."""

    def __init__(self):
        self.client_headers = REQUEST_HEADERS

    async def _fetch_advisory_details(
        self,
        client: httpx.AsyncClient,
        advisory_id: str
    ) -> Optional[dict]:

        detail_url = (
            f"{CERT_IN_BASE_URL}/s2cMainServlet"
            f"?pageid=PUBVLNOTES02&VLCODE={advisory_id}"
        )

        try:
            response = await client.get(detail_url)
            response.raise_for_status()

            parser = AdvisoryDetailParser()
            parser.feed(response.text)

            details = parser.get_details()

            if not details["title"]:
                logger.warning(
                    "No title found for advisory %s",
                    advisory_id
                )
                return None

            return {
                "id": advisory_id,
                "title": details["title"],
                "publisher": "CERT-In",
                "original_url": detail_url,
                "publication_date": details["publication_date"],
                "location": "India",
                "verification_status": "official_source",
                "summary": None,
                "summary_type": "original"
            }

        except httpx.HTTPError:
            logger.exception(
                "Unable to fetch advisory %s",
                advisory_id
            )
            return None

        except Exception:
            logger.exception(
                "Error parsing advisory %s",
                advisory_id
            )
            return None

    async def get_news(
        self,
        location: Optional[str] = None,
        limit: int = 20
    ) -> list[dict]:

        if location and location.strip().casefold() not in {
            "india", "national", "all"
        }:
            return []

        year = datetime.now().year

        listing_url = (
            f"{CERT_IN_BASE_URL}/s2cMainServlet"
            f"?pageid=PUBADVLIST02&year={year}"
        )

        try:
            async with httpx.AsyncClient(
                timeout=30.0,
                follow_redirects=True,
                headers=self.client_headers
            ) as client:

                response = await client.get(listing_url)
                response.raise_for_status()

                parser = AdvisoryListParser()
                parser.feed(response.text)

                articles = []

                for advisory in parser.advisories:
                    if len(articles) >= limit:
                        break

                    article = await self._fetch_advisory_details(
                        client,
                        advisory["id"]
                    )

                    if article:
                        articles.append(article)

                logger.info(
                    "Retrieved %d CERT-In advisories",
                    len(articles)
                )

                return articles

        except httpx.HTTPError:
            logger.exception("Unable to fetch CERT-In listing.")
            return []

        except Exception:
            logger.exception("Error processing CERT-In advisories.")
            return []

    async def get_news_by_id(
        self,
        news_id: str
    ) -> Optional[dict]:

        if not re.fullmatch(r"CIAD-\d{4}-\d+", news_id):
            return None

        try:
            async with httpx.AsyncClient(
                timeout=30.0,
                follow_redirects=True,
                headers=self.client_headers
            ) as client:

                return await self._fetch_advisory_details(
                    client,
                    news_id
                )

        except Exception:
            logger.exception(
                "Unable to retrieve advisory %s",
                news_id
            )
            return None


