"use client";

import { useEffect, useRef, useState } from "react";
import type { CircleMarker, Map as LeafletMap, Marker, LatLngTuple } from "leaflet";
import type { Coordinates } from "@/lib/location/model";

export function IncidentMap({ point, center, device, deviceLabel, label, unavailable, onPoint, auto = false }: {
  point: Coordinates | null; center?: Coordinates | null; device?: Coordinates | null; deviceLabel?: string;
  label: string; unavailable: string; onPoint?: (point: Coordinates) => void; auto?: boolean;
}) {
  const [enabled, setEnabled] = useState(auto);
  const [failed, setFailed] = useState(false);
  const element = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const marker = useRef<Marker | null>(null);
  const deviceMarker = useRef<CircleMarker | null>(null);
  const latest = useRef({ point, center, device, deviceLabel, onPoint, label });
  useEffect(() => { latest.current = { point, center, device, deviceLabel, onPoint, label }; }, [point, center, device, deviceLabel, onPoint, label]);
  const editable = Boolean(onPoint);

  useEffect(() => {
    if (!enabled || !element.current) return;
    let disposed = false;
    const node = element.current;
    void import("leaflet").then((L) => {
      if (disposed) return;
      const current = latest.current;
      const focus = current.center ?? current.point;
      const center: LatLngTuple = focus ? [focus.lat, focus.lon] : [22.5, 79];
      const view = L.map(node, { scrollWheelZoom: false }).setView(center, focus ? 15 : 5);
      map.current = view;
      const tiles = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19, attribution: '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>',
      }).addTo(view);
      tiles.on("tileerror", () => setFailed(true));
      tiles.on("tileload", () => setFailed(false));
      const pin = L.marker(center, {
        draggable: editable, title: current.label, alt: current.label,
        icon: L.divIcon({ className: "incident-pin", iconSize: [24, 26], iconAnchor: [12, 25] }),
      });
      marker.current = pin;
      if (current.point) pin.setLatLng([current.point.lat, current.point.lon]).addTo(view);
      const position = L.circleMarker(center, { color: "#185ba2", fillColor: "#237ed7", fillOpacity: 0.9, radius: 7, interactive: false });
      if (current.deviceLabel) position.bindTooltip(current.deviceLabel);
      deviceMarker.current = position;
      if (current.device) position.setLatLng([current.device.lat, current.device.lon]).addTo(view);

      function choose(lat: number, lon: number) {
        pin.setLatLng([lat, lon]).addTo(view);
        latest.current.onPoint?.({ lat: Number(lat.toFixed(6)), lon: Number(lon.toFixed(6)) });
      }
      if (editable) {
        view.on("click", ({ latlng }) => choose(latlng.lat, latlng.wrap().lng));
        pin.on("dragend", () => { const value = pin.getLatLng().wrap(); choose(value.lat, value.lng); });
      }
    }).catch(() => { if (!disposed) setFailed(true); });
    return () => {
      disposed = true;
      map.current?.remove();
      map.current = null;
      marker.current = null;
      deviceMarker.current = null;
    };
  }, [enabled, editable]);

  useEffect(() => {
    if (center && map.current) map.current.setView([center.lat, center.lon], 15);
  }, [center]);

  useEffect(() => {
    if (!deviceMarker.current || !map.current) return;
    if (device) deviceMarker.current.setLatLng([device.lat, device.lon]).addTo(map.current);
    else deviceMarker.current.remove();
  }, [device]);

  useEffect(() => {
    if (!map.current || !marker.current) return;
    if (!point) { marker.current.remove(); return; }
    const next: LatLngTuple = [point.lat, point.lon];
    marker.current.setLatLng(next).addTo(map.current);
    // Keep map clicks and drags in view; move to freshly searched or typed points outside the viewport.
    if (map.current.getZoom() < 8 || !map.current.getBounds().contains(next)) map.current.setView(next, 14);
  }, [point]);

  return (
    <div className="incident-map-wrap">
      {!enabled && <button className="button button-outline" type="button" onClick={() => setEnabled(true)}>{label}</button>}
      {enabled && <div ref={element} className="incident-map" role="region" aria-label={label} />}
      {failed && <p className="field-help" role="status">{unavailable}</p>}
    </div>
  );
}
