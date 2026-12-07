import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearGeocodeCache,
  reverseGeocode,
  searchLocations,
} from "@/lib/geocode";

afterEach(() => {
  clearGeocodeCache();
  vi.restoreAllMocks();
});

describe("reverseGeocode", () => {
  it("resolves English US label from Nominatim and caches for 30 minutes", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          display_name: "Mountain View, Santa Clara County, California, United States",
          address: {
            city: "Mountain View",
            state: "California",
            "ISO3166-2-lvl4": "US-CA",
            country: "United States",
            country_code: "us",
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const now = 1_700_000_000_000;
    const first = await reverseGeocode(37.3861, -122.0839, {
      locale: "en",
      fetchImpl: fetchMock,
      now,
    });

    expect(first).toBe("Mountain View, CA");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toContain("https://nominatim.openstreetmap.org/reverse");
    expect(String(url)).toContain("format=jsonv2");
    expect(String(url)).toContain("zoom=13");
    expect(String(url)).toContain("accept-language=en");
    const headers = init?.headers as Record<string, string>;
    expect(headers["User-Agent"]).toBe("LittleHours/0.1 (parent-helper-pwa)");

    // Second call for nearby rounded coordinates within 30 min hits cache
    const second = await reverseGeocode(37.388, -122.081, {
      locale: "en",
      fetchImpl: fetchMock,
      now: now + 10 * 60 * 1000,
    });

    expect(second).toBe("Mountain View, CA");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("resolves Korean neighborhood and city label when locale is ko", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          address: {
            borough: "강남구",
            city: "서울",
            country: "대한민국",
            country_code: "kr",
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const label = await reverseGeocode(37.5172, 127.0473, {
      locale: "ko",
      fetchImpl: fetchMock,
    });

    expect(label).toBe("강남구, 서울");
    const [url] = fetchMock.mock.calls[0]!;
    expect(String(url)).toContain("accept-language=ko");
  });

  it("returns null gracefully on HTTP error or network failure without caching", async () => {
    const failingFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("Service Unavailable", { status: 503 }))
      .mockRejectedValueOnce(new DOMException("Aborted", "AbortError"))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            address: {
              city: "Palo Alto",
              state: "California",
              country_code: "us",
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );

    expect(
      await reverseGeocode(37.4419, -122.143, { fetchImpl: failingFetch })
    ).toBeNull();
    expect(
      await reverseGeocode(37.4419, -122.143, { fetchImpl: failingFetch })
    ).toBeNull();

    // Third attempt succeeds because failures were not cached
    expect(
      await reverseGeocode(37.4419, -122.143, { fetchImpl: failingFetch })
    ).toBe("Palo Alto, CA");
    expect(failingFetch).toHaveBeenCalledTimes(3);
  });
});

describe("searchLocations", () => {
  it("maps Open-Meteo Geocoding results into clean GeocodedLocation labels", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          results: [
            {
              name: "Palo Alto",
              latitude: 37.44188,
              longitude: -122.14302,
              country: "United States",
              country_code: "US",
              admin1: "California",
            },
            {
              name: "Seoul",
              latitude: 37.566,
              longitude: 126.9784,
              country: "South Korea",
              country_code: "KR",
              admin1: "Seoul",
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const results = await searchLocations("Palo Alto", {
      locale: "en",
      count: 5,
      fetchImpl: fetchMock,
    });

    expect(results).toEqual([
      {
        name: "Palo Alto",
        label: "Palo Alto, California, US",
        lat: 37.44188,
        lng: -122.14302,
        country: "United States",
        admin1: "California",
      },
      {
        name: "Seoul",
        label: "Seoul, South Korea",
        lat: 37.566,
        lng: 126.9784,
        country: "South Korea",
        admin1: "Seoul",
      },
    ]);

    const [url] = fetchMock.mock.calls[0]!;
    expect(String(url)).toContain("https://geocoding-api.open-meteo.com/v1/search");
    expect(String(url)).toContain("name=Palo+Alto");
    expect(String(url)).toContain("count=5");
    expect(String(url)).toContain("language=en");
    expect(String(url)).toContain("format=json");
  });

  it("returns empty array for blank query or fetch failure", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new Error("Network offline"));

    expect(await searchLocations("   ", { fetchImpl: fetchMock })).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();

    expect(await searchLocations("Seattle", { fetchImpl: fetchMock })).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
