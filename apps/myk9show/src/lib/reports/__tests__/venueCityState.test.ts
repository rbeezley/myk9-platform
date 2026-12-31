import { describe, expect, it } from 'vitest';
import { venueCityState } from '../venueCityState';

describe('venueCityState (MYK9-3835)', () => {
  it.each([
    ['Expo Center\n123 Main St, Topeka, KS 66601', 'Topeka', 'KS'],
    ['123 Main St, Overland Park, Kansas, USA', 'Overland Park', 'KS'],
    ['Olathe, ks', 'Olathe', 'KS'],
    ['Fairgrounds, Tulsa OK 74101-1234', 'Tulsa', 'OK'],
    ['Fairgrounds\nTulsa, OK, 74101', 'Tulsa', 'OK'],
    ['1 Hall Rd, Washington, D.C. 20001', 'Washington', 'DC'],
    ['Albany, New York', 'Albany', 'NY'],
  ])('reads %j', (location, city, state) => {
    expect(venueCityState(location)).toEqual({ city, state });
  });

  it.each([
    [undefined],
    [''],
    ['Test Venue'],
    ['KS'],
    ['123 Main St, KS 66601'],
    ['Fairgrounds, Tulsa OK'],
    ['Halifax, NS B3H 1A1'],
  ])('leaves %j blank rather than guessing', location => {
    expect(venueCityState(location)).toBeNull();
  });
});
