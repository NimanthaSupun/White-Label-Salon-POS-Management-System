import { salonPhotos } from "@/lib/salon-photos";

export const statement =
  "Your craft deserves your attention. Let the everyday details find their place in one calm, connected workspace.";

export const features = [
  {
    title: "Appointments",
    eyebrow: "Plan the day",
    description:
      "Balance bookings, availability and stylist schedules in one place.",
    photo: salonPhotos.service,
  },
  {
    title: "Point of sale",
    eyebrow: "Finish the visit",
    description: "Bring services, retail products and checkout together.",
    photo: salonPhotos.reception,
  },
  {
    title: "Inventory",
    eyebrow: "Stay prepared",
    description: "Keep track of products and supplies used throughout the day.",
    photo: salonPhotos.inventory,
  },
  {
    title: "People & spaces",
    eyebrow: "Work together",
    description: "Coordinate your staff, stations and customer information.",
    photo: salonPhotos.heroDesktop,
  },
];

export const workflow = [
  {
    label: "Morning / 01",
    title: "Plan",
    description: "See appointments and prepare your team.",
  },
  {
    label: "Throughout the day / 02",
    title: "Serve",
    description: "Coordinate services and checkout.",
  },
  {
    label: "Evening / 03",
    title: "Review",
    description: "Review daily activity in one workspace.",
  },
];
