import base64
import io
import math

import numpy as np
from matplotlib.collections import Collection
from matplotlib.colors import to_rgba
from matplotlib.lines import Line2D
from matplotlib.patches import Patch
from matplotlib.text import Text


class FigureExportService:
    """Encode a matplotlib figure in a validated publication output format."""

    FORMATS = {
        "svg": "image/svg+xml",
        "png": "image/png",
        "pdf": "application/pdf",
        "tiff": "image/tiff",
        "eps": "application/postscript",
    }
    TRANSPARENT_FORMATS = {"svg", "png", "pdf", "tiff"}

    @classmethod
    def render(
        cls,
        figure,
        output_format: str = "svg",
        *,
        dpi: int | float = 300,
        transparent: bool = False,
        pad_inches: float = 0.04,
    ) -> dict:
        normalized = cls.normalize_format(output_format)
        parsed_dpi = cls.normalize_dpi(dpi)

        use_transparency = bool(transparent) and normalized in cls.TRANSPARENT_FORMATS
        if normalized == "eps":
            cls._flatten_transparency(figure)
        output = io.BytesIO()
        figure.savefig(
            output,
            format=normalized,
            dpi=parsed_dpi,
            transparent=use_transparency,
            facecolor="none" if use_transparency else "white",
            bbox_inches="tight",
            pad_inches=pad_inches,
        )
        return {
            "format": normalized,
            "extension": normalized,
            "mime": cls.FORMATS[normalized],
            "data": base64.b64encode(output.getvalue()).decode("ascii"),
            "dpi": parsed_dpi,
            "transparent": use_transparency,
            "renderer": "matplotlib",
        }

    @classmethod
    def normalize_format(cls, output_format) -> str:
        normalized = str(output_format or "svg").lower().lstrip(".")
        if normalized in {"tif", "tiff"}:
            normalized = "tiff"
        if normalized not in cls.FORMATS:
            supported = ", ".join(name.upper() for name in cls.FORMATS)
            raise ValueError(f"Unsupported output format: {output_format}. Choose {supported}.")
        return normalized

    @staticmethod
    def normalize_dpi(dpi) -> int:
        try:
            parsed = int(float(dpi))
        except (TypeError, ValueError, OverflowError):
            parsed = 300
        if not math.isfinite(parsed) or not 72 <= parsed <= 2400:
            raise ValueError("Output DPI must be between 72 and 2400.")
        return parsed

    @classmethod
    def _flatten_transparency(cls, figure):
        """Approximate alpha against white for PostScript, which has no alpha channel."""
        for artist in figure.findobj():
            alpha = artist.get_alpha() if hasattr(artist, "get_alpha") else None
            if isinstance(artist, Collection):
                cls._flatten_collection(artist, alpha)
            elif isinstance(artist, Patch):
                artist.set_facecolor(cls._opaque_color(artist.get_facecolor(), alpha))
                artist.set_edgecolor(cls._opaque_color(artist.get_edgecolor(), alpha))
                artist.set_alpha(1.0)
            elif isinstance(artist, (Line2D, Text)):
                artist.set_color(cls._opaque_color(artist.get_color(), alpha))
                artist.set_alpha(1.0)

    @classmethod
    def _flatten_collection(cls, artist: Collection, alpha):
        for getter_name, setter_name in (
            ("get_facecolors", "set_facecolors"),
            ("get_edgecolors", "set_edgecolors"),
        ):
            colors = getattr(artist, getter_name)()
            if colors is None or len(colors) == 0:
                continue
            flattened = np.array([cls._opaque_color(color, alpha) for color in colors])
            getattr(artist, setter_name)(flattened)
        artist.set_alpha(1.0)

    @staticmethod
    def _opaque_color(color, artist_alpha=None):
        try:
            rgba = np.array(to_rgba(color), dtype=float)
        except (TypeError, ValueError):
            return color
        effective_alpha = rgba[3]
        if effective_alpha >= 1 and artist_alpha is not None:
            effective_alpha = float(artist_alpha)
        rgb = rgba[:3] * effective_alpha + (1.0 - effective_alpha)
        return (*rgb, 1.0)
