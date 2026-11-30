import type { Locale } from "./direction";
import type { TravelServiceType } from "./travelIntent";

export const travelCopy = {
  en: {
    title: "Travel & Transport",
    hint: "Say where and when — EchoMind drafts an estimate card.",
    estimate: "Estimate",
    hotel: "Hotel",
    arrival: "Estimated arrival",
    price: "Estimated total",
    nights: "nights",
    missing: "Add a destination to get an estimate.",
    services: {
      flight: "Flight",
      train: "Train",
      hotel: "Hotel stay",
      taxi: "Taxi",
      bus: "Coach",
      unknown: "Trip",
    } satisfies Record<TravelServiceType, string>,
  },
  fa: {
    title: "سفر و حمل‌ونقل",
    hint: "مقصد و زمان را بگویید — اکومایند کارت برآورد می‌سازد.",
    estimate: "برآورد",
    hotel: "هتل",
    arrival: "رسیدن تقریبی",
    price: "جمع تقریبی",
    nights: "شب",
    missing: "برای برآورد قیمت یک مقصد بنویسید.",
    services: {
      flight: "پرواز",
      train: "قطار",
      hotel: "اقامت هتل",
      taxi: "تاکسی",
      bus: "اتوبوس",
      unknown: "سفر",
    } satisfies Record<TravelServiceType, string>,
  },
} as const;

export function travelText(locale: Locale) {
  return travelCopy[locale];
}
