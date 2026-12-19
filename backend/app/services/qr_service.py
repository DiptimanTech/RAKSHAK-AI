
from io import BytesIO
import logging

import qrcode

logger = logging.getLogger(__name__)


class QRService:
    """Service for generating QR codes."""

    def generate_qr(self, content: str) -> BytesIO:
        if not isinstance(content, str) or not content.strip():
            raise ValueError("QR code content cannot be empty.")

        content = content.strip()

        if len(content) > 2000:
            raise ValueError("QR code content exceeds the 2000-character limit.")

        try:
            qr = qrcode.QRCode(
                version=None,
                error_correction=qrcode.constants.ERROR_CORRECT_M,
                box_size=10,
                border=4
            )

            qr.add_data(content)
            qr.make(fit=True)

            image = qr.make_image(
                fill_color="black",
                back_color="white"
            )

            image_buffer = BytesIO()
            image.save(image_buffer, format="PNG")
            image_buffer.seek(0)

            return image_buffer

        except Exception:
            logger.exception("QR code generation failed.")
            raise RuntimeError("Unable to generate QR code.") from None


qr_service = QRService()
