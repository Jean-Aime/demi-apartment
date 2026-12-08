export interface NavItem {
  label: string;
  to: string;
}

export const siteName = 'DEMI APARTMENT';

// PLACEHOLDER contact details. Replace with the property's confirmed details.
export const contact = {
  email: 'reservations@example.com',
  phone: '+250 000 000 000',
  address: 'Kimironko, Kigali, Rwanda',
} as const;

export const propertyMapLocation = {
  coordinates: '-1.9239339,30.1022414',
  directionsUrl: 'https://www.google.com/maps/dir/?api=1&destination=-1.9239339%2C30.1022414',
  mapEmbedUrl: 'https://maps.google.com/maps?q=-1.9239339%2C30.1022414&z=17&output=embed',
  placeUrl: 'https://www.google.com/maps/search/?api=1&query=-1.9239339%2C30.1022414',
} as const;

export const navigation: NavItem[] = [
  { label: 'Residences', to: '/apartments' },
  { label: 'Gallery', to: '/gallery' },
  { label: 'Experience', to: '/experience' },
  { label: 'About', to: '/about' },
  { label: 'Contact', to: '/contact' },
];

// Social profiles appear in the footer once confirmed by the property owner.
export const socialLinks: NavItem[] = [];

export interface Review {
  quote: string;
  guestName: string;
  stayLabel: string;
}

// Only verified guest reviews belong here. Leave empty until reviews are collected.
export const verifiedReviews: Review[] = [];
