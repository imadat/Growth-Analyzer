import sys

import numpy as np
import pandas as pd


class DataAnalyzer:
    """Excelファイルを読み込み・保持し、解析を提供するクラス"""

    def __init__(self):
        self.data = None
        self.filepath = None
        self.skipped_sheets = []

    @staticmethod
    def get_numeric_columns(df: pd.DataFrame) -> list:
        """Return columns that contain at least one value convertible to a number."""
        if df is None or df.empty:
            return []

        cols = []
        for col in df.columns:
            numeric = pd.to_numeric(df[col], errors="coerce")
            if numeric.notna().any():
                cols.append(col)
        return cols

    @staticmethod
    def _to_numeric_frame(df: pd.DataFrame, columns=None) -> pd.DataFrame:
        if columns is None:
            columns = df.columns
        return df.reindex(columns=columns).apply(pd.to_numeric, errors="coerce")

    @staticmethod
    def _same_time_values(left: pd.Series, right: pd.Series) -> bool:
        left = left.reset_index(drop=True)
        right = right.reset_index(drop=True)
        if len(left) != len(right):
            return False

        if left.equals(right):
            return True

        left_num = pd.to_numeric(left, errors="coerce")
        right_num = pd.to_numeric(right, errors="coerce")
        if left_num.notna().all() and right_num.notna().all():
            return bool(
                np.allclose(
                    left_num.to_numpy(dtype=float),
                    right_num.to_numpy(dtype=float),
                    equal_nan=True,
                )
            )

        return left.astype(str).equals(right.astype(str))

    def load_excel(self, filepath: str):
        self.filepath = filepath

        with pd.ExcelFile(filepath) as xls:
            sheets = xls.sheet_names

            if "OD" not in sheets:
                raise ValueError("必須シート 'OD' が見つかりません。")

            od_raw = pd.read_excel(xls, sheet_name="OD")
            if "Date" in od_raw.columns:
                od_raw = od_raw.drop(columns=["Date"])
            if "Time" not in od_raw.columns:
                raise ValueError("シート 'OD' に 'Time' 列が存在しません。")

            od_header = list(od_raw.columns)
            od_nrows = len(od_raw)
            od_df = od_raw.set_index("Time")

            data_map = {"OD": od_df}
            skipped = []

            for sheet in sheets:
                if sheet == "OD":
                    continue

                df_raw = pd.read_excel(xls, sheet_name=sheet)
                if "Date" in df_raw.columns:
                    df_raw = df_raw.drop(columns=["Date"])

                header_ok = list(df_raw.columns) == od_header
                nrows_ok = len(df_raw) == od_nrows
                has_time = "Time" in df_raw.columns
                time_ok = has_time and self._same_time_values(df_raw["Time"], od_raw["Time"])

                if header_ok and nrows_ok and has_time and time_ok:
                    data_map[sheet] = df_raw.set_index("Time")
                else:
                    skipped.append(sheet)

        self.skipped_sheets = skipped
        self.data = data_map
        return data_map

    def _debug_non_numeric(self, series: pd.Series, name: str):
        coerced = pd.to_numeric(series, errors="coerce")
        bad_mask = coerced.isna() & ~series.isna()
        bad_count = int(bad_mask.sum())
        if bad_count == 0:
            return

        bad_vals = series[bad_mask]
        print(
            f"[DataAnalyzer][WARN] '{name}': non-numeric count={bad_count}",
            file=sys.stderr,
        )
        print(
            f"[DataAnalyzer][WARN] '{name}': examples={bad_vals.head(20).to_list()}",
            file=sys.stderr,
        )

    def compute_gdcw(self, dcw_coeff: float = 1.0) -> pd.DataFrame:
        if not self.data or "OD" not in self.data or self.data["OD"].empty:
            raise ValueError("ODデータが読み込まれていません。")

        od_df = self.data["OD"].copy()
        coef = float(dcw_coeff)

        for c in od_df.columns:
            od_df[c] = pd.to_numeric(od_df[c], errors="coerce")

        return od_df * coef

    def compute_cumulative_biomass(self, dcw_coeff: float = 1.0) -> pd.DataFrame:
        if not self.data or "OD" not in self.data or self.data["OD"].empty:
            raise ValueError("ODデータが読み込まれていません。")

        g = self.compute_gdcw(dcw_coeff=dcw_coeff).copy()
        t = pd.to_numeric(g.index, errors="coerce").astype(float)

        if np.any(~np.isfinite(t)):
            bad = g.index[~np.isfinite(t)]
            raise ValueError(f"Time index に非数値が含まれます: {list(bad)[:10]}")

        if not np.all(np.diff(t) >= 0):
            order = np.argsort(t)
            g = g.iloc[order]
            t = np.asarray(t)[order]

        num_cols = self.get_numeric_columns(g)
        xdt = pd.DataFrame(index=g.index, columns=g.columns, dtype=float)

        for c in num_cols:
            y = pd.to_numeric(g[c], errors="coerce").to_numpy(dtype=float)
            valid = np.isfinite(y)
            if not valid.any():
                continue

            # Integrate between measured OD values using their actual time gaps.
            # Missing OD rows remain unavailable for fitting, without poisoning
            # all later cumulative values or treating missing biomass as zero.
            measured_y = y[valid]
            measured_t = np.asarray(t)[valid]
            area_increments = 0.5 * (measured_y[1:] + measured_y[:-1]) * np.diff(measured_t)
            cumulative = np.full(y.shape, np.nan)
            cumulative[valid] = np.concatenate([[0.0], np.cumsum(area_increments)])
            xdt[c] = cumulative

        return xdt

    def _get_range_df(self, y_range_sheet: str | None) -> pd.DataFrame | None:
        if not y_range_sheet:
            return None
        if not self.data:
            return None
        return self.data.get(y_range_sheet)

    def _make_range_mask(
        self,
        y_series: pd.Series | None,
        time_vals,
        use_y_range: bool = True,
        y_min: float | None = None,
        y_max: float | None = None,
        use_time_range: bool = False,
        time_min: float | None = None,
        time_max: float | None = None,
    ) -> pd.Series:
        idx = y_series.index if y_series is not None else pd.Index(time_vals)
        mask = pd.Series(True, index=idx)

        if use_y_range and y_series is not None:
            y_num = pd.to_numeric(y_series, errors="coerce")

            if y_min is not None and np.isfinite(y_min):
                mask &= y_num >= y_min
            if y_max is not None and np.isfinite(y_max):
                mask &= y_num <= y_max

        if use_time_range:
            t_num = pd.to_numeric(pd.Series(time_vals, index=idx), errors="coerce")

            if time_min is not None and np.isfinite(time_min):
                mask &= t_num >= time_min
            if time_max is not None and np.isfinite(time_max):
                mask &= t_num <= time_max

        return mask.fillna(False)

    @staticmethod
    def _sample_time_settings(
        sample,
        sample_time_ranges,
        use_time_range: bool,
        time_min: float | None,
        time_max: float | None,
    ):
        custom = (sample_time_ranges or {}).get(str(sample))
        if isinstance(custom, dict) and bool(custom.get("enabled", False)):
            return (
                True,
                custom.get("time_min"),
                custom.get("time_max"),
            )
        return use_time_range, time_min, time_max

    def compute_growth_summary_by_column(
        self,
        y_range_sheet: str = "OD",
        y_min: float | None = None,
        y_max: float | None = None,
        use_y_range: bool = True,
        time_min: float | None = None,
        time_max: float | None = None,
        use_time_range: bool = False,
        dcw_coeff: float = 1.0,
        sample_time_ranges: dict | None = None,
    ) -> pd.DataFrame:
        if not self.data or "OD" not in self.data or self.data["OD"].empty:
            raise ValueError("ODデータが読み込まれていません。")

        od_df = self.data["OD"]
        time_vals = pd.Series(
            pd.to_numeric(od_df.index, errors="coerce"),
            index=od_df.index,
            dtype=float,
        )
        range_df = self._get_range_df(y_range_sheet)

        for col in od_df.columns:
            self._debug_non_numeric(od_df[col], f"OD col '{col}'")

        num_cols = self.get_numeric_columns(od_df)

        rows = []
        for col in num_cols:
            od_series = pd.to_numeric(od_df[col], errors="coerce")

            y_series = None
            if range_df is not None and col in range_df.columns:
                y_series = pd.to_numeric(range_df[col], errors="coerce")

            sample_use_time, sample_time_min, sample_time_max = (
                self._sample_time_settings(
                    col,
                    sample_time_ranges,
                    use_time_range,
                    time_min,
                    time_max,
                )
            )
            mask = self._make_range_mask(
                y_series=y_series,
                time_vals=od_df.index,
                use_y_range=use_y_range,
                y_min=y_min,
                y_max=y_max,
                use_time_range=sample_use_time,
                time_min=sample_time_min,
                time_max=sample_time_max,
            )

            x_full = time_vals[mask]
            y_raw_full = (od_series * float(dcw_coeff)).replace(0, np.nan)
            y_full = np.log(y_raw_full[mask])

            sel = np.isfinite(x_full) & np.isfinite(y_full)
            x = x_full[sel].to_numpy(dtype=float)
            y = y_full[sel].to_numpy(dtype=float)
            n = x.size

            if n >= 2 and np.unique(x).size >= 2:
                a, b = np.polyfit(x, y, 1)
                y_hat = a * x + b

                ss_res = float(np.sum((y - y_hat) ** 2))
                ss_tot = float(np.sum((y - np.mean(y)) ** 2))
                r2 = float(1.0 - (ss_res / ss_tot if ss_tot > 0 else np.nan))

                s2 = float(ss_res / (n - 2)) if n > 2 else np.nan
                sxx = float(np.sum((x - np.mean(x)) ** 2))
                se_slope = float(np.sqrt(s2 / sxx)) if (n > 2 and sxx > 0) else np.nan

                mu_per_h = float(a)
            else:
                a = b = r2 = se_slope = np.nan
                mu_per_h = np.nan

            rows.append(
                {
                    "Compound": str(col),
                    "points(n)": int(n),
                    "time_min": float(np.min(x)) if n else np.nan,
                    "time_max": float(np.max(x)) if n else np.nan,
                    "slope (1/time)": float(a) if np.isfinite(a) else np.nan,
                    "mu (1/h)": float(mu_per_h) if np.isfinite(mu_per_h) else np.nan,
                    "intercept": float(b) if np.isfinite(b) else np.nan,
                    "R^2": float(r2) if np.isfinite(r2) else np.nan,
                    "slope_SE": float(se_slope) if np.isfinite(se_slope) else np.nan,
                }
            )

        return pd.DataFrame(
            rows,
            columns=[
                "Compound",
                "points(n)",
                "time_min",
                "time_max",
                "slope (1/time)",
                "mu (1/h)",
                "intercept",
                "R^2",
                "slope_SE",
            ],
        )

    def compute_uptake_rates_by_sheet(
        self,
        y_range_sheet: str = "OD",
        y_min: float | None = None,
        y_max: float | None = None,
        use_y_range: bool = True,
        time_min: float | None = None,
        time_max: float | None = None,
        use_time_range: bool = False,
        dcw_coeff: float = 1.0,
        sample_time_ranges: dict | None = None,
    ):
        if not self.data or "OD" not in self.data or self.data["OD"].empty:
            raise ValueError("ODデータが読み込まれていません。")

        od_df = self.data["OD"].copy()
        xdt = self.compute_cumulative_biomass(dcw_coeff=dcw_coeff)

        num_cols = self.get_numeric_columns(od_df)
        od_num = self._to_numeric_frame(od_df, num_cols)
        xdf = self._to_numeric_frame(xdt, num_cols)

        range_df = self._get_range_df(y_range_sheet)

        results = {}
        for sheet, df in self.data.items():
            if sheet in ("OD", "Summary", "gDCW", "∫X dt"):
                continue

            ydf = self._to_numeric_frame(df, num_cols)

            rows = []
            for col in num_cols:
                y_series = None
                if range_df is not None and col in range_df.columns:
                    y_series = pd.to_numeric(range_df[col], errors="coerce")

                sample_use_time, sample_time_min, sample_time_max = (
                    self._sample_time_settings(
                        col,
                        sample_time_ranges,
                        use_time_range,
                        time_min,
                        time_max,
                    )
                )
                mask_col = self._make_range_mask(
                    y_series=y_series,
                    time_vals=od_num.index,
                    use_y_range=use_y_range,
                    y_min=y_min,
                    y_max=y_max,
                    use_time_range=sample_use_time,
                    time_min=sample_time_min,
                    time_max=sample_time_max,
                )

                idx_keep = od_num.index[mask_col]

                x = xdf.loc[idx_keep, col]
                y = ydf.loc[idx_keep, col]

                sel = np.isfinite(x) & np.isfinite(y)
                selected_times = pd.to_numeric(
                    pd.Series(idx_keep, index=idx_keep), errors="coerce"
                ).loc[sel]
                x = x.loc[sel].to_numpy(dtype=float)
                y = y.loc[sel].to_numpy(dtype=float)
                n = int(x.size)

                if n >= 2 and np.unique(x).size >= 2:
                    x0 = x[0]
                    x_ = x - x0

                    a, b = np.polyfit(x_, y, 1)
                    y_hat = a * x_ + b

                    ss_res = float(np.sum((y - y_hat) ** 2))
                    ss_tot = float(np.sum((y - np.mean(y)) ** 2))
                    r2 = float(1.0 - (ss_res / ss_tot if ss_tot > 0 else np.nan))

                    if n > 2:
                        s2 = float(ss_res / (n - 2))
                        sxx = float(np.sum((x_ - np.mean(x_)) ** 2))
                        se_slope = float(np.sqrt(s2 / sxx)) if sxx > 0 else np.nan
                    else:
                        se_slope = np.nan

                    rate = float(a)
                else:
                    rate = b = r2 = se_slope = np.nan

                rows.append(
                    {
                        "Sample": str(col),
                        "rate (mmol g^-1 h^-1)": rate,
                        "intercept": b,
                        "R^2": r2,
                        "SE": se_slope,
                        "points(n)": n,
                        "time_min": float(selected_times.min()) if n else np.nan,
                        "time_max": float(selected_times.max()) if n else np.nan,
                    }
                )

            results[sheet] = pd.DataFrame(
                rows,
                columns=[
                    "Sample",
                    "rate (mmol g^-1 h^-1)",
                    "intercept",
                    "R^2",
                    "SE",
                    "points(n)",
                    "time_min",
                    "time_max",
                ],
            )

        return results
