"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import { LocateFixed, LoaderCircle, MapPin, Navigation } from "lucide-react";
import { FeatureFrame } from "../../../components/dashboard/FeatureFrame";
import { getApiError } from "../../../lib/feature-api";
import { api } from "../../../lib/api";

type Station = { osm_id: number; osm_type: string; name: string; latitude: number; longitude: number; distance_m: number; phone?: string; website?: string; opening_hours?: string; source: string; verification_status: string; osm_url: string; address?: { full?: string; street?: string; city?: string; postcode?: string } };
type StationResponse = { count: number; radius_m: number; verification_notice: string; stations: Station[] };

export default function PolicePage() {
  const [address, setAddress] = useState("");
  const [radius, setRadius] = useState(5000);
  const [stations, setStations] = useState<Station[]>([]);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function loadNearby(latitude: number, longitude: number) {
    const { data } = await api.get<StationResponse>("/police/nearby", { params: { latitude, longitude, radius } });
    setStations(data.stations ?? []);
    setNotice(data.verification_notice ?? "Locations are mapped data. Verify before visiting.");
  }

  function useMyLocation() {
    setError("");
    if (!navigator.geolocation) {
      setError("Location is unavailable in this browser. Search with an address instead.");
      return;
    }
    setLoading(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => { void loadNearby(coords.latitude, coords.longitude).catch((requestError) => setError(getApiError(requestError, "Nearby stations could not be loaded."))).finally(() => setLoading(false)); },
      () => { setError("Location access failed. Allow location permission or search with an address."); setLoading(false); },
      { enableHighAccuracy: true, timeout: 15000 }
    );
  }

  async function searchAddress(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError("");
    try {
      const { data } = await api.get<{ found: boolean; latitude?: number; longitude?: number; display_name?: string; message?: string }>("/police/geocode", { params: { address: address.trim() } });
      if (!data.found || data.latitude == null || data.longitude == null) {
        setStations([]);
        setNotice(data.message ?? "No matching address found.");
        return;
      }
      await loadNearby(data.latitude, data.longitude);
      if (data.display_name) setNotice((current) => `${current} Search area: ${data.display_name}`);
    } catch (requestError) {
      setError(getApiError(requestError, "Address lookup is unavailable."));
    } finally {
      setLoading(false);
    }
  }

  return <FeatureFrame title="Police help" description="Find mapped police station locations near you or search around an address.">
    <div className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6 md:grid-cols-[0.8fr_1.2fr]">
      <button type="button" onClick={useMyLocation} disabled={loading} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-sky-600 px-5 text-sm font-semibold text-white hover:bg-sky-500 disabled:opacity-60">{loading ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <LocateFixed className="h-4 w-4" />} Use my location</button>
      <form onSubmit={searchAddress} className="flex min-w-0 flex-col gap-2 min-[450px]:flex-row"><input required minLength={3} maxLength={300} value={address} onChange={(event) => setAddress(event.target.value)} aria-label="Search by area or address" placeholder="Search by area or address" className="min-h-12 min-w-0 flex-1 rounded-xl border border-slate-300 px-3 text-sm outline-none focus:border-sky-500 focus:ring-4 focus:ring-sky-100" /><button disabled={loading} className="rounded-xl border border-slate-300 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60">Search</button></form>
      <label className="flex flex-wrap items-center gap-2 border-t border-blue-50 pt-4 text-sm font-semibold text-slate-700 md:col-span-2">Search radius <select value={radius} onChange={(event) => setRadius(Number(event.target.value))} className="ml-2 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-800"><option value={1000}>1 km</option><option value={5000}>5 km</option><option value={10000}>10 km</option><option value={20000}>20 km</option></select></label>
    </div>
    {error && <p role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>}
    {notice && <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-900">{notice}</p>}
    {stations.length > 0 && <section className="mt-7"><h2 className="mb-3 text-base font-semibold text-slate-900">{stations.length} mapped location(s)</h2><div className="grid gap-3">{stations.map((station) => <article key={`${station.osm_type}-${station.osm_id}`} className="rounded-2xl border border-slate-200 bg-white p-5"><div className="flex flex-col justify-between gap-3 sm:flex-row"><div><h3 className="font-semibold text-slate-900">{station.name}</h3><p className="mt-1 text-sm text-slate-600">{station.address?.full ?? [station.address?.street, station.address?.city, station.address?.postcode].filter(Boolean).join(", ") ?? "Address not listed"}</p><p className="mt-2 text-xs text-slate-500">{station.distance_m >= 1000 ? `${(station.distance_m / 1000).toFixed(1)} km` : `${station.distance_m} m`} away · Unverified map record</p></div><div className="flex flex-wrap items-start gap-3"><a href={`https://www.google.com/maps/search/?api=1&query=${station.latitude},${station.longitude}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-sm font-medium text-sky-700 hover:text-sky-900"><Navigation className="h-4 w-4" /> Directions</a><a href={station.osm_url} target="_blank" rel="noreferrer" className="text-sm text-slate-500 hover:text-slate-800">OpenStreetMap</a></div></div>{station.phone && <a className="mt-3 inline-flex min-h-11 items-center rounded-xl bg-blue-50 px-4 text-sm font-bold text-blue-800 hover:bg-blue-100" href={`tel:${station.phone}`}>{station.phone}</a>}</article>)}</div></section>}
    {!loading && !error && notice && stations.length === 0 && <div className="mt-5 rounded-2xl border border-slate-200 bg-white p-8 text-center"><MapPin className="mx-auto h-6 w-6 text-slate-400" /><p className="mt-2 text-sm text-slate-600">No stations found for this search.</p></div>}
    <p className="mt-6 text-xs leading-5 text-slate-500">Emergency? Call your local emergency number directly. This locator uses OpenStreetMap and does not confirm that a station is open or operational.</p>
  </FeatureFrame>;
}
