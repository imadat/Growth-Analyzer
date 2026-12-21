from functools import lru_cache
from pathlib import Path

import matplotlib as mpl
from matplotlib import font_manager
from matplotlib.text import Text


class PlotFontService:
    """Use the bundled Japanese font for every plot, including math and legends."""

    FAMILY = "Noto Sans JP"

    @staticmethod
    @lru_cache(maxsize=1)
    def configure():
        font_path = Path(__file__).resolve().parent.parent / "assets" / "fonts" / "NotoSansJP-Regular.ttf"
        font_manager.fontManager.addfont(str(font_path))
        mpl.rcParams["font.family"] = [PlotFontService.FAMILY]
        mpl.rcParams["mathtext.fontset"] = "custom"
        for style in ("rm", "it", "bf", "bfit", "sf", "tt", "cal"):
            mpl.rcParams[f"mathtext.{style}"] = PlotFontService.FAMILY

    @classmethod
    def apply(cls, figure):
        cls.configure()
        for text in figure.findobj(Text):
            text.set_fontfamily(cls.FAMILY)
            text.set_math_fontfamily("custom")
