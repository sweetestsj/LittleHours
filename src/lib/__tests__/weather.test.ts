import { afterEach, describe, expect, it, vi } from "vitest";
import {
  classifyWeather,
  clearWeatherCache,
  fetchWeather,
  getTimeOfDay,
} from "@/lib/weather";

describe("classifyWeather", () => {
  it("classifies clear warm weather as sunny and outdoor-friendly", () => {
    const result = classifyWeather({
      temperatureF: 72,
      precipitationMm: 0,
      windSpeedMph: 6,
      weatherCode: 0,
    });

    expect(result.condition).toBe("sunny");
    expect(result.outdoorFriendly).toBe(true);
    expect(result.label).toBe("Clear");
    expect(result.advisory).toBeNull();
  });

  it("classifies overcast moderate weather as mild", () => {
    const result = classifyWeather({
      temperatureF: 65,
      precipitationMm: 0,
      windSpeedMph: 8,
      weatherCode: 3,
    });

    expect(result.condition).toBe("mild");
    expect(result.outdoorFriendly).toBe(true);
    expect(result.label).toBe("Overcast");
  });

  it("classifies light rain as rainy, outdoor-friendly with rain gear advisory", () => {
    const result = classifyWeather({
      temperatureF: 60,
      precipitationMm: 0.8,
      windSpeedMph: 7,
      weatherCode: 61,
    });

    expect(result.condition).toBe("rainy");
    expect(result.outdoorFriendly).toBe(true);
    expect(result.label).toBe("Light rain");
    expect(result.advisory).toContain("rain boots");
  });

  it("marks heavy rain and thunderstorms as not outdoor-friendly", () => {
    const heavyRain = classifyWeather({
      temperatureF: 58,
      precipitationMm: 3.5,
      windSpeedMph: 10,
      weatherCode: 65,
    });
    expect(heavyRain.condition).toBe("rainy");
    expect(heavyRain.outdoorFriendly).toBe(false);

    const storm = classifyWeather({
      temperatureF: 70,
      precipitationMm: 0.4,
      windSpeedMph: 15,
      weatherCode: 95,
    });
    expect(storm.condition).toBe("rainy");
    expect(storm.outdoorFriendly).toBe(false);
    expect(storm.label).toBe("Thunderstorm");
  });

  it("classifies hot and extreme heat appropriately", () => {
    const hot = classifyWeather({
      temperatureF: 86,
      precipitationMm: 0,
      windSpeedMph: 5,
      weatherCode: 0,
    });
    expect(hot.condition).toBe("hot");
    expect(hot.outdoorFriendly).toBe(true);
    expect(hot.advisory).toBeTruthy();

    const extremeHeat = classifyWeather({
      temperatureF: 96,
      precipitationMm: 0,
      windSpeedMph: 4,
      weatherCode: 0,
    });
    expect(extremeHeat.condition).toBe("hot");
    expect(extremeHeat.outdoorFriendly).toBe(false);
  });

  it("classifies cold, freezing, and high-wind conditions", () => {
    const cold = classifyWeather({
      temperatureF: 44,
      precipitationMm: 0,
      windSpeedMph: 6,
      weatherCode: 2,
    });
    expect(cold.condition).toBe("cold");
    expect(cold.outdoorFriendly).toBe(true);

    const freezing = classifyWeather({
      temperatureF: 34,
      precipitationMm: 0,
      windSpeedMph: 6,
      weatherCode: 1,
    });
    expect(freezing.condition).toBe("cold");
    expect(freezing.outdoorFriendly).toBe(false);

    const windy = classifyWeather({
      temperatureF: 68,
      precipitationMm: 0,
      windSpeedMph: 28,
      weatherCode: 2,
    });
    expect(windy.condition).toBe("mild");
    expect(windy.outdoorFriendly).toBe(false);
  });
});

describe("fetchWeather", () => {
  afterEach(() => {
    clearWeatherCache();
    vi.restoreAllMocks();
  });

  it("fetches Open-Meteo JSON, normalizes snapshot, and caches for 15 minutes", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          current: {
            temperature_2m: 75.4,
            apparent_temperature: 76.2,
            precipitation: 0,
            weather_code: 0,
            wind_speed_10m: 5.2,
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const t0 = 1_700_000_000_000;
    const first = await fetchWeather(37.7749, -122.4194, {
      fetchImpl: fetchMock,
      now: t0,
    });

    expect(first.source).toBe("open-meteo");
    expect(first.temperatureF).toBe(75);
    expect(first.temperatureC).toBe(23.9);
    expect(first.condition).toBe("sunny");
    expect(first.summary).toBe("75°F · Clear");
    expect(first.outdoorFriendly).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const calledUrl = String(fetchMock.mock.calls[0]?.[0]);
    expect(calledUrl).toContain("api.open-meteo.com/v1/forecast");
    expect(calledUrl).toContain("temperature_unit=fahrenheit");

    // Second call within 15 minutes for same rounded area hits in-memory cache
    const second = await fetchWeather(37.7711, -122.4201, {
      fetchImpl: fetchMock,
      now: t0 + 5 * 60 * 1000,
    });
    expect(second).toEqual(first);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // After 15 minutes, cache expires and refetches
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          current: {
            temperature_2m: 64,
            apparent_temperature: 64,
            precipitation: 0,
            weather_code: 2,
            wind_speed_10m: 7,
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const third = await fetchWeather(37.7749, -122.4194, {
      fetchImpl: fetchMock,
      now: t0 + 16 * 60 * 1000,
    });
    expect(third.temperatureF).toBe(64);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("falls back gracefully on network error or timeout", async () => {
    const abortError = new DOMException("The operation was aborted", "AbortError");
    const fetchMock = vi.fn<typeof fetch>().mockRejectedValue(abortError);

    const snapshot = await fetchWeather(40.7128, -74.006, {
      fetchImpl: fetchMock,
      now: 1_700_000_000_000,
    });

    expect(snapshot.source).toBe("fallback");
    expect(snapshot.temperatureF).toBe(68);
    expect(snapshot.condition).toBe("mild");
    expect(snapshot.outdoorFriendly).toBe(true);
    expect(snapshot.summary).toBe("68°F · Partly cloudy");
  });

  it("falls back gracefully on non-OK HTTP status", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response("Service Unavailable", { status: 503 }));

    const snapshot = await fetchWeather(47.6062, -122.3321, {
      fetchImpl: fetchMock,
      now: 1_700_000_000_000,
    });

    expect(snapshot.source).toBe("fallback");
    expect(snapshot.temperatureF).toBe(68);
  });
});

describe("getTimeOfDay", () => {
  it("maps hours to the expected time-of-day buckets", () => {
    expect(getTimeOfDay(new Date(2026, 4, 10, 6, 30)).timeOfDay).toBe("early_morning");
    expect(getTimeOfDay(new Date(2026, 4, 10, 9, 15)).timeOfDay).toBe("morning");
    expect(getTimeOfDay(new Date(2026, 4, 10, 12, 0)).timeOfDay).toBe("midday");
    expect(getTimeOfDay(new Date(2026, 4, 10, 15, 45)).timeOfDay).toBe("afternoon");
    expect(getTimeOfDay(new Date(2026, 4, 10, 19, 0)).timeOfDay).toBe("evening");
    expect(getTimeOfDay(new Date(2026, 4, 10, 2, 10)).timeOfDay).toBe("evening");

    const morning = getTimeOfDay(new Date(2026, 4, 10, 9, 5));
    expect(morning.timeOfDayLabel).toBe("Morning");
    expect(morning.localTimeLabel).toMatch(/9:05\s?AM/i);
  });
});
