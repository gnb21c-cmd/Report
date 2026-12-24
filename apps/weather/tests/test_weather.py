import datetime as dt
import json
import unittest

from report_weather.relay import FirebaseRelay
from report_weather.weather import Kma, days_to_fetch, forecast_detail, latest_forecast_base, parse_asos, parse_forecast, parse_precip, parse_snow


def fc(date, time, cat, val):
    return {"baseDate": "20261002", "baseTime": "0500", "category": cat, "fcstDate": date, "fcstTime": time, "fcstValue": val}


class ParseTest(unittest.TestCase):
    def test_asos(self):
        days = parse_asos(
            [
                {"tm": "2026-09-25", "stnId": "119", "maxTa": "23.8", "minTa": "17.3", "sumRn": "6.0", "avgTca": "8"},
                {"tm": "2026-09-26", "maxTa": "26.5", "minTa": "", "sumRn": "", "avgTca": "7.1"},
                {"tm": "2026-09-27", "maxTa": "28", "minTa": "16", "sumRn": "35", "avgTca": "9"},
                {"tm": "2026-01-10", "maxTa": "-1", "minTa": "-8", "sumRn": "0.5", "ddMefs": "2.1"},
                {"tm": "2026-09-29", "maxTa": "26.9", "minTa": "13.9", "avgTca": "2"},
            ]
        )
        self.assertEqual([(d["key"], d["icon"]) for d in days], [("rain", "🌧️"), ("cloudy", "☁️"), ("heavyrain", "⛈️"), ("snow", "❄️"), ("sunny", "☀️")])
        self.assertIsNone(days[1]["tempMin"])  # 빈 값은 0도가 아니라 없음
        self.assertEqual((days[0]["tempMax"], days[0]["source"]), (23.8, "observed"))

    def test_forecast(self):
        items = [fc("20261002", f"{h:02d}00", "TMP", str(10 + h // 2)) for h in range(24)]
        items += [fc("20261002", "0600", "TMN", "11.0"), fc("20261002", "1500", "TMX", "23.0")]
        items += [fc("20261002", f"{h:02d}00", "SKY", "1" if h < 15 else "4") for h in range(6, 22)]
        items += [fc("20261002", f"{h:02d}00", "PTY", "0") for h in range(6, 22)]
        items += [fc("20261002", "1200", "PCP", "강수없음"), fc("20261003", "0000", "TMP", "12")]
        [d] = parse_forecast(items)  # 10/3 은 자정 한 칸뿐이라 버림
        self.assertEqual((d["date"], d["key"], d["tempMax"], d["tempMin"], d["source"]), ("2026-10-02", "sunny", 23.0, 11.0, "forecast"))
        self.assertEqual([parse_precip(x) for x in ("강수없음", "1mm 미만", "30.0~50.0mm", "50.0mm 이상")], [0, 0.5, 30, 50])

    def test_base_and_span(self):
        self.assertEqual(latest_forecast_base(dt.datetime(2026, 10, 2, 5, 9)), ("20261002", "0200"))
        self.assertEqual(latest_forecast_base(dt.datetime(2026, 10, 2, 1, 0)), ("20261001", "2300"))
        today = dt.date(2026, 10, 2)
        self.assertEqual(days_to_fetch(today, set(), "2026-09-01"), ("2026-09-01", "2026-10-01"))
        have = {(dt.date(2026, 9, 1) + dt.timedelta(days=i)).isoformat() for i in range(25)}
        self.assertEqual(days_to_fetch(today, have, "2026-09-01"), ("2026-09-26", "2026-10-01"))
        have |= {"2026-09-26", "2026-09-27", "2026-09-28", "2026-09-29", "2026-09-30", "2026-10-01"}
        self.assertIsNone(days_to_fetch(today, have, "2026-09-01"))

    def test_kma_errors_readable(self):
        k = Kma({"serviceKey": "x"}, opener=lambda url: "<OpenAPI_ServiceResponse><cmmMsgHeader><returnReasonCode>30</returnReasonCode></cmmMsgHeader></OpenAPI_ServiceResponse>")
        with self.assertRaisesRegex(Exception, "등록되지 않은 인증키"):
            k.observed("2026-10-01", "2026-10-01")


class FakeKma:
    conf = {"since": "2026-09-29"}

    def __init__(self):
        self.asked = []

    def observed(self, a, b):
        self.asked.append((a, b))
        days = []
        d = dt.date.fromisoformat(a)
        while d <= dt.date.fromisoformat(b):
            days.append({"date": d.isoformat(), "key": "sunny", "label": "맑음", "icon": "☀️", "tempMax": 20.0, "tempMin": 10.0, "rainMm": 0, "source": "observed", "basis": "119"})
            d += dt.timedelta(days=1)
        return days

    def forecast(self, now):
        return [{"date": "2026-10-01", "key": "rain", "label": "비", "icon": "🌧️", "tempMax": 18.0, "tempMin": 12.0, "rainMm": 3, "source": "forecast", "basis": "202610010500"}]


class FakeRelay:
    def __init__(self, have=None):
        self.have = dict(have or {})
        self.put = []

    def weather_sources(self, since=None):
        self.asked = getattr(self, "asked", []) + [since]
        return {d: v for d, v in self.have.items() if since is None or d >= since}

    def put_weather(self, d):
        self.put.append((d["date"], d["source"]))
        self.have[d["date"]] = d["source"] + ("-partial" if d["source"] == "observed" and (d["tempMax"] is None or d["tempMin"] is None) else "")


class RunTest(unittest.TestCase):
    def run_once(self, relay, kma, now, errors=None):
        import importlib.util, pathlib, sys
        # __main__ 은 불러오면 main() 을 돌리므로 run 만 꺼내 씀
        src = pathlib.Path(__file__).resolve().parents[1] / "src" / "report_weather" / "__main__.py"
        code = src.read_text(encoding="utf-8").replace("sys.exit(main())", "")
        ns = {"__name__": "report_weather._t", "__package__": "report_weather"}
        exec(compile(code, str(src), "exec"), ns)
        return ns["run"](relay, kma, now, errors)

    def test_backfill_then_only_new(self):
        relay, kma = FakeRelay(), FakeKma()
        done = self.run_once(relay, kma, dt.datetime(2026, 10, 1, 22, 10))
        self.assertEqual(done, [("2026-09-29", "observed"), ("2026-09-30", "observed"), ("2026-10-01", "forecast")])
        # 다음 날: 어제(10/1) 관측만 받아 예보를 바꿈
        done = self.run_once(relay, kma, dt.datetime(2026, 10, 2, 9, 0))
        self.assertEqual(kma.asked[-1], ("2026-10-01", "2026-10-01"))
        self.assertEqual(done, [("2026-10-01", "observed")])  # 가짜 예보는 10/1 것뿐이고 10/1 은 이미 관측이라 건너뜀

    def test_long_backfill_is_split(self):
        relay, kma = FakeRelay(), FakeKma()
        kma.conf = {"since": "2026-01-01"}
        self.run_once(relay, kma, dt.datetime(2026, 10, 1, 9, 0))
        self.assertEqual(kma.asked[0], ("2026-01-01", "2026-03-01"))  # 60일씩
        self.assertEqual(kma.asked[-1][1], "2026-09-30")
        self.assertTrue(all((dt.date.fromisoformat(b) - dt.date.fromisoformat(a)).days < 60 for a, b in kma.asked))

    def test_observed_failure_keeps_forecast(self):
        from report_weather.weather import WeatherError

        class SlowKma(FakeKma):
            def observed(self, a, b):
                raise WeatherError("기상청 서버에 연결하지 못했습니다", retry=True)

        relay, errors = FakeRelay(), []
        done = self.run_once(relay, SlowKma(), dt.datetime(2026, 10, 1, 9, 0), errors)
        self.assertEqual(done, [("2026-10-01", "forecast")])  # 관측이 안 돼도 예보는 올라감
        self.assertEqual(len(errors), 1)

    def test_observed_without_temps_is_fetched_again(self):
        """기상청이 어제 관측을 아침 일찍 최고/최저 없이 먼저 내주는 날 — 비어 있으면 끝난 날로 치지 않고 다시 받음"""

        class EarlyKma(FakeKma):
            blank = True

            def observed(self, a, b):
                days = super().observed(a, b)
                if self.blank:
                    for d in days:
                        d["tempMax"] = d["tempMin"] = None
                return days

        relay, kma = FakeRelay({"2026-09-29": "observed", "2026-09-30": "observed"}), EarlyKma()
        self.run_once(relay, kma, dt.datetime(2026, 10, 2, 6, 30))
        self.assertEqual(relay.have["2026-10-01"], "observed-partial")
        kma.blank = False
        done = self.run_once(relay, kma, dt.datetime(2026, 10, 2, 7, 30))
        self.assertEqual(kma.asked[-1], ("2026-10-01", "2026-10-01"))
        self.assertIn(("2026-10-01", "observed"), done)
        self.assertEqual(relay.have["2026-10-01"], "observed")
        # 다 받은 뒤엔 다시 묻지 않음
        n = len(kma.asked)
        self.run_once(relay, kma, dt.datetime(2026, 10, 2, 8, 30))
        self.assertEqual(len(kma.asked), n)

    def test_old_partial_day_does_not_loop(self):
        """오래전(7일 넘은) 날이 최고/최저 없이 남아 있어도 매시간 그날부터 다시 받지 않음"""
        have = {"2026-09-29": "observed-partial", "2026-09-30": "observed", "2026-10-01": "observed"}
        relay, kma = FakeRelay(have), FakeKma()
        self.run_once(relay, kma, dt.datetime(2026, 10, 9, 9, 0))
        self.assertEqual(kma.asked[0][0], "2026-10-02")

    def test_reads_recent_docs_only(self):
        """매시간 날씨 문서 전부를 읽지 않음 — 최근 60일만 (2026-12-24 클라우드 무료 읽기 한도), 최근 문서가 없을 때만 전부"""
        have = {}
        d = dt.date(2025, 1, 1)
        while d <= dt.date(2026, 12, 23):
            have[d.isoformat()] = "observed"
            d += dt.timedelta(days=1)
        relay, kma = FakeRelay(have), FakeKma()
        kma.conf = {"since": "2025-01-01"}
        done = self.run_once(relay, kma, dt.datetime(2026, 12, 24, 9, 0))
        self.assertEqual(relay.asked, ["2026-10-25"])  # 전부 읽기(None) 없음
        self.assertEqual(kma.asked, [])  # 어제까지 다 있음 → 관측 다시 안 받음
        self.assertEqual(done, [("2026-10-01", "forecast")])
        # 최근 60일이 비어 있으면(오래 멈춘 뒤) 전부 읽고 빈 날부터 채움
        old = {k: v for k, v in have.items() if k < "2026-09-01"}
        relay2, kma2 = FakeRelay(old), FakeKma()
        kma2.conf = {"since": "2025-01-01"}
        self.run_once(relay2, kma2, dt.datetime(2026, 12, 24, 9, 0))
        self.assertEqual(relay2.asked, ["2026-10-25", None])
        self.assertEqual(kma2.asked[0][0], "2026-09-01")



class ForecastLogTest(unittest.TestCase):
    """날씨 규칙 2단계 — 예보를 날짜 문서의 fc{며칠 전} 칸에 따로 남김 (관측이 와도 지워지지 않음)"""

    def test_detail_am_pm(self):
        d = "20261015"
        items = [fc(d, f"{h:02d}00", "SKY", "4" if h >= 13 else "1") for h in range(10, 20)]
        items += [fc(d, f"{h:02d}00", "POP", "60" if h >= 14 else "20") for h in range(10, 20)]
        items += [fc(d, f"{h:02d}00", "PTY", "1" if h in (15, 16) else "0") for h in range(10, 20)]
        items += [fc(d, "1500", "PCP", "1mm 미만"), fc(d, "1600", "PCP", "2.0mm"), fc(d, "0300", "PCP", "1.0mm")]
        items += [fc(d, "1100", "SNO", "적설없음"), fc("20261016", "0000", "TMP", "12")]
        out = forecast_detail(items)
        self.assertEqual(list(out), ["2026-10-15"])  # 16일은 영업 시간 예보가 없어 버림
        x = out["2026-10-15"]
        self.assertEqual((x["r"], x["ar"], x["pr"], x["at"], x["pt"], x["ps"], x["pop"]), (3.5, 0, 2.5, "", "비", 0, 60))
        self.assertEqual((x["sky"], x["sky4"]), (0.7, 0.7))
        self.assertEqual([parse_snow(v) for v in ("적설없음", "1cm 미만", "3.0cm")], [0, 0.5, 3.0])

    def test_put_keeps_log(self):
        calls = []

        def post(url, body, token=None, method="POST", timeout=20):
            calls.append((url, method, body))
            return {"idToken": "t", "expiresIn": "3600"} if "signInWithPassword" in url or "accounts" in url else {}

        r = FirebaseRelay({"apiKey": "k", "projectId": "p", "board": "b", "email": "e", "password": "w"}, post=post)
        r.put_weather({"date": "2026-10-15", "key": "rain", "label": "비", "icon": "🌧️", "tempMax": 1.0, "tempMin": 0.0, "rainMm": 3, "source": "observed", "basis": "119"})
        r.put_fc_log("2026-10-15", 3, {"pt": "비", "pr": 2.5})
        url, method, body = calls[-2]
        self.assertIn("updateMask.fieldPaths=date", url)  # 날씨 칸만 바꿈 → fc 칸은 남음
        self.assertNotIn("fc3", url)
        url, method, body = calls[-1]
        self.assertTrue(url.endswith("weather/2026-10-15?updateMask.fieldPaths=fc3"))
        self.assertEqual(json.loads(body["fields"]["fc3"]["stringValue"]), {"pt": "비", "pr": 2.5})

    def test_run_logs_leads(self):
        class K(FakeKma):
            def forecast_both(self, now):
                return self.forecast(now), {"2026-10-01": {"pt": "비"}, "2026-10-04": {"pt": ""}, "2026-10-09": {"pt": "눈"}, "2026-09-30": {"pt": ""}}

        class R(FakeRelay):
            def __init__(self, have=None):
                super().__init__(have)
                self.log = []

            def put_fc_log(self, date, lead, det):
                self.log.append((date, lead))

        relay = R({"2026-09-30": "observed"})
        RunTest.run_once(None, relay, K(), dt.datetime(2026, 10, 1, 9, 0))
        # 그날(0) · 3일 전 기록, 5일 넘게 앞(10-09) · 이미 관측된 날(09-30)은 안 남김
        self.assertEqual(relay.log, [("2026-10-01", 0), ("2026-10-04", 3)])


if __name__ == "__main__":
    unittest.main()


class RelayRecentTest(unittest.TestCase):
    """보관함에서 최근 날씨 문서만 읽는 요청 모양 (since 부터 문서 이름 순 · 칸 셋만 · 300개씩)"""

    def test_since_query(self):
        from report_weather.relay import FirebaseRelay

        sent = []

        def post(url, body, token=None, method="POST", timeout=20):
            if "signInWithPassword" in url:
                return {"idToken": "t", "expiresIn": "3600"}
            sent.append((url, body, method))
            root = "projects/p/databases/(default)/documents/boards/b/weather/"
            return [
                {"document": {"name": root + "2026-12-23", "fields": {"source": {"stringValue": "observed"}, "tempMax": {"doubleValue": 3.0}, "tempMin": {"doubleValue": -4.0}}}},
                {"document": {"name": root + "2026-12-24", "fields": {"source": {"stringValue": "observed"}, "tempMax": {"nullValue": None}}}},
                {"document": {"name": root + "2026-12-25", "fields": {"source": {"stringValue": "forecast"}}}},
                {"readTime": "x"},
            ]

        relay = FirebaseRelay({"apiKey": "k", "projectId": "p", "email": "e", "password": "w", "board": "b"}, post=post)
        got = relay.weather_sources("2026-10-25")
        self.assertEqual(got, {"2026-12-23": "observed", "2026-12-24": "observed-partial", "2026-12-25": "forecast"})
        self.assertEqual(len(sent), 1)
        url, body, method = sent[0]
        self.assertTrue(url.endswith("/documents/boards/b:runQuery"))
        self.assertEqual(method, "POST")
        q = body["structuredQuery"]
        self.assertEqual(q["from"], [{"collectionId": "weather"}])
        self.assertEqual(q["startAt"], {"values": [{"referenceValue": "projects/p/databases/(default)/documents/boards/b/weather/2026-10-25"}], "before": True})
        self.assertEqual([f["fieldPath"] for f in q["select"]["fields"]], ["source", "tempMax", "tempMin"])
