import base64
import unittest

from matplotlib.figure import Figure

from services.figure_export_service import FigureExportService


class FigureExportServiceTest(unittest.TestCase):
    def setUp(self):
        self.figure = Figure(figsize=(2, 1), dpi=100)
        axis = self.figure.add_subplot(111)
        axis.plot([0, 1], [0, 1], label="A")

    def test_all_publication_formats_are_encoded(self):
        signatures = {
            "svg": b"<?xml",
            "png": b"\x89PNG",
            "pdf": b"%PDF",
            "tiff": (b"II*\x00", b"MM\x00*"),
            "eps": b"%!PS",
        }

        for output_format, signature in signatures.items():
            with self.subTest(output_format=output_format):
                rendered = FigureExportService.render(
                    self.figure,
                    output_format,
                    dpi=300,
                    transparent=True,
                )
                data = base64.b64decode(rendered["data"])
                valid = data.startswith(signature) if isinstance(signature, bytes) else data.startswith(signature)
                self.assertTrue(valid)
                self.assertEqual(rendered["format"], output_format)
                self.assertEqual(rendered["dpi"], 300)
                self.assertEqual(rendered["transparent"], output_format != "eps")

    def test_invalid_format_and_dpi_are_rejected(self):
        with self.assertRaisesRegex(ValueError, "Unsupported output format"):
            FigureExportService.render(self.figure, "bmp")
        with self.assertRaisesRegex(ValueError, "DPI"):
            FigureExportService.render(self.figure, "png", dpi=20)


if __name__ == "__main__":
    unittest.main()
