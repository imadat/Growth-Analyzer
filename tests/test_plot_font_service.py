import unittest
import warnings
from pathlib import Path

from matplotlib import font_manager
from matplotlib.text import Text

from services.plot_font_service import PlotFontService
from services.rate_plot_service import RatePlotService
from services.timecourse_plot_service import TimecoursePlotService


class PlotFontServiceTest(unittest.TestCase):
    def test_bundled_font_covers_japanese_in_preview_export_and_all_text(self):
        rate = {
            "samples": ["A.1"],
            "items": ["増殖速度 μ (/h)", "取り込み速度"],
            "values": {"A.1": {"増殖速度 μ (/h)": 0.3, "取り込み速度": 0.5}},
        }
        config = {
            "fontFamily": "DejaVu Sans",
            "plotMode": "Combined",
            "title": "日本語のサンプル名",
            "yScale": "log",
            "showValues": True,
            "samples": {"A.1": {"label": "対照１"}},
        }
        with warnings.catch_warnings(record=True) as caught:
            warnings.simplefilter("always")
            figure, _ = RatePlotService._build_figure(rate, config)
            preview = RatePlotService.render(rate, config)
            exported = TimecoursePlotService.export({
                "series": [{"name": "A.1", "label": "対照１", "points": [{"x": 0, "y": 1}]}],
                "config": {"title": "増殖曲線", "showTitle": True, "yScale": "log"},
                "output": {"format": "pdf"},
            })
        self.assertFalse([warning for warning in caught if "Glyph" in str(warning.message)])
        self.assertIn("NotoSansJP", preview["svg"])
        self.assertIn("NotoSansJP", preview["legend"]["svg"])
        self.assertEqual(exported["format"], "pdf")
        self.assertTrue(all(text.get_fontfamily() == [PlotFontService.FAMILY] for text in figure.findobj(Text)))
        # Resolve directly to the shipped file as well, independent of installed fonts.
        bundled = Path(__file__).resolve().parent.parent / "assets/fonts/NotoSansJP-Regular.ttf"
        self.assertEqual(font_manager.FontProperties(fname=bundled).get_name(), PlotFontService.FAMILY)
