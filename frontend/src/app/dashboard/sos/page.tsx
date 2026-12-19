"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  LoaderCircle,
  LocateFixed,
  MapPin,
  MapPinned,
  Phone,
  RefreshCw,
  Siren,
  ShieldCheck,
} from "lucide-react";
import { FeatureFrame } from "../../../components/dashboard/FeatureFrame";
import { getApiError } from "../../../lib/feature-api";
import { api } from "../../../lib/api";

type SosLocation = {
  latitude: number;
  longitude: number;
  accuracy_m?: number | null;
  source: "device" | "address";
  label: string;
};
type AlertResult = {
  alert_id: string;
  status: string;
  support_status?: string;
  message: string;
  dispatch_status?: string;
  notification_status?: Record<string, string>;
};
type PoliceStation = {
  name: string;
  latitude: number;
  longitude: number;
  distance_m: number;
  phone?: string | null;
  website?: string | null;
  address?: { full?: string | null; street?: string | null; city?: string | null };
  opening_hours?: string | null;
  source?: string;
  verification_status?: string;
  osm_url?: string;
};

function locationErrorMessage(error: GeolocationPositionError) {
  if (error.code === 1) return "Location permission was denied. Allow location access in this site’s browser settings, then try again. If this page uses a local network address, open it over HTTPS first.";
  if (error.code === 2) return "Your device could not determine its location. Turn on location services, check your signal, or use the address lookup below.";
  if (error.code === 3) return "Location lookup timed out. Move somewhere with a clearer GPS signal and retry, or use the address lookup below.";
  return "We could not read your location. Retry or use the address lookup below.";
}

function normalizedPhone(phone?: string | null) {
  return phone?.replace(/[^\d+]/g, "") ?? "";
}

export default function SosPage() {
  const [emergencyType, setEmergencyType] = useState("general");
  const [contactPhone, setContactPhone] = useState("");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [locating, setLocating] = useState(false);
  const [lookingUpAddress, setLookingUpAddress] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<AlertResult | null>(null);
  const [location, setLocation] = useState<SosLocation | null>(null);
  const [address, setAddress] = useState("");
  const [stations, setStations] = useState<PoliceStation[]>([]);
  const [stationError, setStationError] = useState("");
  const [loadingStations, setLoadingStations] = useState(false);

  async function findNearbyStations(selectedLocation: SosLocation) {
    setLoadingStations(true);
    setStationError("");
    try {
      const { data } = await api.get<{ stations: PoliceStation[] }>("/police/nearby", {
        params: { latitude: selectedLocation.latitude, longitude: selectedLocation.longitude, radius: 10000 },
      });
      setStations((data.stations ?? []).slice(0, 5));
      if (!data.stations?.length) setStationError("No mapped police stations were returned near this location.");
    } catch (requestError) {
      setStations([]);
      setStationError(getApiError(requestError, "Nearby station details are temporarily unavailable."));
    } finally {
      setLoadingStations(false);
    }
  }

  function captureDeviceLocation(): Promise<SosLocation> {
    setError("");
    if (typeof window !== "undefined" && !window.isSecureContext) {
      const message = "This page is using an insecure HTTP address. Mobile browsers block GPS access on local network addresses such as http://192.168.x.x. Open RAKSHAK AI over HTTPS, or use the address lookup below.";
      setError(message);
      return Promise.reject(new Error(message));
    }
    if (!navigator.geolocation) {
      const message = "This browser does not provide GPS location. Use the address lookup below to select your current area.";
      setError(message);
      return Promise.reject(new Error(message));
    }

    setLocating(true);
    return new Promise((resolve, reject) => {
      navigator.geolocation.getCurrentPosition((position) => {
        const selectedLocation: SosLocation = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy_m: position.coords.accuracy,
          source: "device",
          label: "Device GPS",
        };
        setLocation(selectedLocation);
        setResult(null);
        setError("");
        void findNearbyStations(selectedLocation);
        setLocating(false);
        resolve(selectedLocation);
      }, (geolocationError) => {
        const message = locationErrorMessage(geolocationError);
        setError(message);
        setLocating(false);
        reject(new Error(message));
      }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 30000 });
    });
  }

  async function useCurrentLocation() {
    try {
      await captureDeviceLocation();
    } catch {
      // The inline location error explains the next step.
    }
  }

  async function lookupAddress() {
    if (!address.trim()) return;
    setLookingUpAddress(true);
    setError("");
    setResult(null);
    try {
      const { data } = await api.get<{ found: boolean; latitude?: number; longitude?: number; display_name?: string; message?: string }>("/police/geocode", { params: { address: address.trim() } });
      if (!data.found || data.latitude == null || data.longitude == null) {
        setError(data.message || "We could not find that address. Add a nearby landmark, city, or postal code and try again.");
        return;
      }
      const selectedLocation: SosLocation = {
        latitude: data.latitude,
        longitude: data.longitude,
        accuracy_m: null,
        source: "address",
        label: data.display_name || address.trim(),
      };
      setLocation(selectedLocation);
      setError("");
      void findNearbyStations(selectedLocation);
    } catch (requestError) {
      setError(getApiError(requestError, "Address lookup is temporarily unavailable."));
    } finally {
      setLookingUpAddress(false);
    }
  }

  async function createAlert(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setResult(null);
    const normalizedContactPhone = contactPhone.trim().replace(/[\s().-]/g, "");
    if (!/^\+[1-9]\d{6,14}$/.test(normalizedContactPhone)) {
      setError("Enter a valid phone number with country code, for example +919876543210.");
      return;
    }
    setSubmitting(true);
    try {
      let selectedLocation = location;
      if (!selectedLocation) {
        try {
          selectedLocation = await captureDeviceLocation();
        } catch {
          return;
        }
      }
      const { data } = await api.post<AlertResult>("/sos/create", {
        latitude: selectedLocation.latitude,
        longitude: selectedLocation.longitude,
        accuracy_m: selectedLocation.accuracy_m,
        location_source: selectedLocation.source,
        location_label: selectedLocation.label,
        emergency_type: emergencyType,
        contact_phone: normalizedContactPhone,
        message: message.trim() || null,
      });
      setResult(data);
    } catch (requestError) {
      setError(getApiError(requestError, "The SOS alert could not be saved. Try again when your connection is available."));
    } finally {
      setSubmitting(false);
    }
  }

  const locationPrecision = location?.source === "device" && location.accuracy_m != null
    ? `GPS accuracy about ${Math.round(location.accuracy_m)} m`
    : location?.source === "address" ? "Approximate address location" : "";

  return <FeatureFrame title="SOS alerts" description="Share your current location with the RAKSHAK AI support desk and find nearby help.">
    <div className="mb-5 flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-950"><Siren className="mt-0.5 h-5 w-5 shrink-0" /><div><p className="font-semibold">SOS alerts enter the support team queue.</p><p className="mt-1">The alert shares the selected location and your message with authorized support agents. It does not automatically call or dispatch police or emergency services. If you are in immediate danger in India, call <a href="tel:112" className="font-bold underline">112</a>.</p></div></div>

    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.3fr)_minmax(300px,0.85fr)]">
      <form onSubmit={createAlert} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
        <div className="flex items-start gap-3"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-700"><Siren className="h-5 w-5" /></span><div><h2 className="font-semibold text-slate-900">Create an SOS alert</h2><p className="mt-1 text-xs leading-5 text-slate-600">Your location is captured once when you send the alert. RAKSHAK AI does not track you in the background.</p></div></div>

        <div className="mt-5 rounded-2xl border border-blue-100 bg-blue-50/50 p-4">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center"><div><p className="text-sm font-semibold text-slate-900">Your location</p>{location ? <p className="mt-1 text-xs text-emerald-800">{location.label} · {locationPrecision}</p> : <p className="mt-1 text-xs text-slate-600">Capture device GPS or locate your current address.</p>}</div><button type="button" disabled={locating || submitting} onClick={() => void useCurrentLocation()} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-sky-200 bg-white px-3.5 text-sm font-semibold text-sky-800 hover:bg-sky-50 disabled:opacity-60">{locating ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <LocateFixed className="h-4 w-4" />}{locating ? "Locating…" : location?.source === "device" ? "Refresh GPS location" : "Use my current location"}</button></div>
          {location && <p className="mt-2 break-all font-mono text-[11px] text-slate-500">{location.latitude.toFixed(5)}, {location.longitude.toFixed(5)}</p>}
          {!location && <div className="mt-4 border-t border-slate-200 pt-4">
            <label htmlFor="sos-address" className="block text-xs font-semibold text-slate-700">Can’t use GPS? Find your area by address</label>
            <div className="mt-2 flex flex-col gap-2 sm:flex-row"><input id="sos-address" value={address} onChange={(event) => setAddress(event.target.value)} maxLength={300} placeholder="Street, landmark, city, or postal code" className="min-h-10 min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus:border-sky-500" /><button type="button" onClick={() => void lookupAddress()} disabled={lookingUpAddress || !address.trim()} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 text-sm font-semibold text-slate-700 hover:border-sky-200 hover:text-sky-800 disabled:opacity-60">{lookingUpAddress ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <MapPin className="h-4 w-4" />}{lookingUpAddress ? "Searching…" : "Find address"}</button></div>
            <p className="mt-2 text-[11px] leading-5 text-slate-500">Address lookup gives an approximate point. Confirm it matches where you are before sending the alert.</p>
          </div>}
        </div>

        <label htmlFor="sos-type" className="mt-5 block text-sm font-semibold text-slate-800">Alert type</label>
        <select id="sos-type" value={emergencyType} onChange={(event) => setEmergencyType(event.target.value)} className="mt-2 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-800 outline-none focus:border-sky-500 sm:max-w-sm"><option value="general">General emergency</option><option value="medical">Medical</option><option value="personal_safety">Personal safety</option><option value="fire">Fire</option><option value="other">Other</option></select>
        <label htmlFor="sos-contact-phone" className="mt-5 block text-sm font-semibold text-slate-800">Your phone number</label>
        <input id="sos-contact-phone" type="tel" inputMode="tel" autoComplete="tel" required maxLength={24} value={contactPhone} onChange={(event) => setContactPhone(event.target.value)} placeholder="+91 98765 43210" className="mt-2 min-h-11 w-full rounded-xl border border-slate-300 px-3.5 text-sm outline-none focus:border-sky-500 focus:ring-4 focus:ring-sky-100 sm:max-w-sm" />
        <p className="mt-1.5 text-xs leading-5 text-slate-500">Include your country code. This number is shared with authorized SOS support staff so they can call you and coordinate help with responders.</p>
        <label htmlFor="sos-message" className="mt-5 block text-sm font-semibold text-slate-800">Message for the support team <span className="font-normal text-slate-500">(optional)</span></label>
        <textarea id="sos-message" maxLength={1000} rows={3} value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Tell the team what happened or what help you need." className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 text-sm outline-none focus:border-sky-500 focus:ring-4 focus:ring-sky-100" />
        {error && <p role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm leading-5 text-rose-800">{error}</p>}
        <button disabled={submitting || locating || lookingUpAddress} className="mt-5 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-rose-600 px-5 py-3 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-60 sm:w-auto">{submitting ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Siren className="h-4 w-4" />}{submitting ? "Sending alert…" : "Send SOS alert to support"}</button>
      </form>

      <aside className="min-w-0 space-y-4">
        <section className="rounded-2xl border border-rose-200 bg-white p-5 shadow-sm">
          <div className="flex items-center gap-2"><Phone className="h-4 w-4 text-rose-700" /><h2 className="font-semibold text-slate-900">India emergency contacts</h2></div>
          <p className="mt-1 text-xs leading-5 text-slate-600">Contact the relevant service directly if you need urgent help.</p>
          <a href="tel:112" className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-rose-100 bg-rose-50 p-3.5 transition hover:border-rose-300"><span><span className="block text-sm font-semibold text-rose-950">Emergency response</span><span className="mt-0.5 block text-xs text-rose-800">Police, fire, medical emergency</span></span><span className="shrink-0 text-xl font-bold text-rose-800">112</span></a>
          <a href="tel:1930" className="mt-2 flex items-center justify-between gap-3 rounded-xl border border-sky-100 bg-sky-50 p-3.5 transition hover:border-sky-300"><span><span className="block text-sm font-semibold text-sky-950">Cyber financial fraud helpline</span><span className="mt-0.5 block text-xs text-sky-800">Call promptly to report online financial fraud</span></span><span className="shrink-0 text-xl font-bold text-sky-800">1930</span></a>
          <a href="https://cybercrime.gov.in/" target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:text-sky-900">National Cyber Crime Reporting Portal <ExternalLink className="h-3 w-3" /></a>
          <a href="https://cybercrime.gov.in/Webform/Crime_NodalGrivanceList.aspx" target="_blank" rel="noreferrer" className="mt-2 flex items-center gap-1 text-xs font-semibold text-sky-700 hover:text-sky-900">State / UT cybercrime officer contacts <ExternalLink className="h-3 w-3" /></a>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-start justify-between gap-3"><div><div className="flex items-center gap-2"><MapPinned className="h-4 w-4 text-sky-700" /><h2 className="font-semibold text-slate-900">Nearby police stations</h2></div><p className="mt-1 text-xs leading-5 text-slate-600">Mapped stations near the selected location. A listing may not be a cybercrime unit.</p></div>{location && <button type="button" aria-label="Refresh nearby stations" onClick={() => void findNearbyStations(location)} disabled={loadingStations} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-60"><RefreshCw className={`h-3.5 w-3.5 ${loadingStations ? "animate-spin" : ""}`} /></button>}</div>
          {!location && <p className="mt-4 rounded-lg border border-dashed border-slate-300 bg-slate-50 p-3 text-xs leading-5 text-slate-500">Select your location to find nearby mapped stations.</p>}
          {loadingStations && <p className="mt-4 flex items-center gap-2 text-xs text-slate-500"><LoaderCircle className="h-3.5 w-3.5 animate-spin text-sky-700" />Finding nearby stations…</p>}
          {stationError && !loadingStations && <p role="status" className="mt-4 rounded-lg bg-amber-50 p-3 text-xs leading-5 text-amber-900">{stationError}</p>}
          {stations.length > 0 && <div className="mt-4 space-y-2">{stations.map((station, index) => {
            const phone = normalizedPhone(station.phone);
            const addressLabel = station.address?.full || [station.address?.street, station.address?.city].filter(Boolean).join(", ");
            return <article key={`${station.name}-${station.latitude}-${index}`} className="rounded-xl border border-slate-200 p-3"><div className="flex items-start justify-between gap-2"><div className="min-w-0"><p className="text-sm font-semibold text-slate-900">{station.name}</p>{addressLabel && <p className="mt-0.5 text-xs text-slate-500">{addressLabel}</p>}</div><span className="shrink-0 rounded-full bg-sky-50 px-2 py-1 text-[10px] font-semibold text-sky-800">{station.distance_m < 1000 ? `${station.distance_m} m` : `${(station.distance_m / 1000).toFixed(1)} km`}</span></div><div className="mt-2 flex flex-wrap gap-3 text-xs">{phone && <a href={`tel:${phone}`} className="inline-flex items-center gap-1 font-semibold text-sky-700 hover:text-sky-900"><Phone className="h-3 w-3" />{station.phone}</a>}<a href={`https://www.google.com/maps/dir/?api=1&destination=${station.latitude},${station.longitude}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-slate-600 hover:text-sky-800">Directions <ExternalLink className="h-3 w-3" /></a>{station.osm_url && <a href={station.osm_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-slate-500 hover:text-slate-700">Map details <ExternalLink className="h-3 w-3" /></a>}</div></article>;
          })}</div>}
          {stations.length > 0 && <p className="mt-3 text-[10px] leading-4 text-slate-500">Station names and phone numbers are community-mapped by OpenStreetMap and may be incomplete or unverified. Call 112 for emergencies.</p>}
        </section>
      </aside>
    </div>

    {result && <section role="status" className="mt-5 rounded-2xl border border-emerald-200 bg-emerald-50 p-5 shadow-sm sm:p-6"><div className="flex items-start gap-3"><CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" /><div className="min-w-0"><h2 className="font-semibold text-emerald-950">SOS alert is in the support queue</h2><p className="mt-1 text-sm leading-6 text-emerald-900">{result.message}</p><dl className="mt-4 grid gap-3 text-sm sm:grid-cols-3"><div><dt className="text-xs text-emerald-800">Alert ID</dt><dd className="mt-1 break-all font-mono text-xs text-emerald-950">{result.alert_id}</dd></div><div><dt className="text-xs text-emerald-800">Location shared</dt><dd className="mt-1 text-xs text-emerald-950">{location?.label ?? "Location captured"}</dd></div><div><dt className="text-xs text-emerald-800">Support status</dt><dd className="mt-1 capitalize text-emerald-950">{result.support_status?.replace(/_/g, " ") ?? "queued"}</dd></div></dl><p className="mt-4 flex items-start gap-2 text-xs leading-5 text-emerald-900"><ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />Authorized support team members can view this alert and its location in their SOS queue. No emergency service has been dispatched by this app.</p></div></div></section>}

    <div className="mt-5 flex items-start gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs leading-5 text-slate-600"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" /><p>Location permission works only on HTTPS or localhost. If you open the app on your phone through a local IP address over HTTP, use the address fallback or switch the app to HTTPS. Share your location only when you want it added to an SOS alert.</p></div>
  </FeatureFrame>;
}
