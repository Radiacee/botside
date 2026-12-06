import { describe, expect, it } from 'vitest';
import { ORGANIZATION_TYPES } from './organization-types';

describe('ORGANIZATION_TYPES', () => {
  it.each([
    'Organization',
    'LocalBusiness',
    'Store',
    'OnlineStore',
    'Corporation',
  ])('holds %s, a type the check names', (type) => {
    expect(ORGANIZATION_TYPES.has(type)).toBe(true);
  });

  it.each([
    // Direct subtypes of Organization.
    'NGO',
    'EducationalOrganization',
    'GovernmentOrganization',
    'MedicalOrganization',
    'SportsOrganization',
    'NewsMediaOrganization',
    'OnlineBusiness',
    // The LocalBusiness subtree, at several depths.
    'ProfessionalService',
    'FoodEstablishment',
    'Restaurant',
    'MedicalBusiness',
    'Dentist',
    'Physician',
    'HomeAndConstructionBusiness',
    'Plumber',
    'ClothingStore',
    'Hotel',
    'SkiResort',
    // Below the direct subtypes of Organization.
    'CollegeOrUniversity',
    'SportsTeam',
    'MusicGroup',
  ])('holds the subtype %s', (type) => {
    expect(ORGANIZATION_TYPES.has(type)).toBe(true);
  });

  it.each([
    'Thing',
    'Person',
    'Place',
    'CivicStructure',
    'Museum',
    'Product',
    'Brand',
    'Offer',
    'WebSite',
    'WebPage',
  ])('leaves out %s, which is not an organization', (type) => {
    expect(ORGANIZATION_TYPES.has(type)).toBe(false);
  });

  it('names each type by its short schema.org name, as the parser does', () => {
    for (const type of ORGANIZATION_TYPES) {
      expect(type).toMatch(/^[A-Z][A-Za-z]+$/);
    }
  });
});
