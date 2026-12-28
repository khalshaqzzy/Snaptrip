import { describe, expect, it } from 'vitest';
import { isMeant } from '../../src/maps/meant.js';

describe('the place that was asked for', () => {
  it.each([
    ['Prambanan temple complex before dusk', 'Prambanan Temple'],
    ['Tirta Empul holy spring, Tampaksiring', 'Tirta Empul Temple'],
    ['Tegallalang rice terraces', 'Tegallalang Rice Terrace'],
    ['Arashiyama Bamboo Grove', 'Arashiyama Bamboo Forest'],
    ['Kraton Yogyakarta', 'Keraton Ngayogyakarta Hadiningrat', 'Yogyakarta'],
    ['Museum Benteng Vredeburg', 'Museum Benteng Vredeburg Yogyakarta'],
    ['Taman Sari Water Castle', 'Tamansari', 'Yogyakarta'],
    ['Malioboro Street', 'Jalan Malioboro'],
    ['Stasiun Banyuwangi Kota', 'Banyuwangi Kota Station', 'Banyuwangi'],
    ['Gudeg Yu Djum', 'Gudeg Yu Djum Pusat'],
    ['Kopi Janji Jiwa', 'Janji Jiwa Jilid 232'],
    ['Suka Espresso', 'Suka Espresso Ubud'],
    ['Ku De Ta', 'KU DE TA'],
    ['Uluwatu Temple at sunset', 'Pura Uluwatu'],
    ['Ubud Palace courtyard', 'Ubud Palace', 'Ubud'],
  ])('takes %s to be %s', (asked, found, city?: string) => {
    expect(isMeant(asked, found, city)).toBe(true);
  });

  it.each([
    ['The Top at Komtar', 'Entopia'],
    ['Kopi Janji Jiwa', 'Ninggal janji coffee shop', 'Banyuwangi'],
    ['Bakso Boedjangan', 'Coklat Boedjangan 2.0', 'Banyuwangi'],
    ['Nasi Tempong Indra', 'Nasi Tempong Mbok Nah', 'Banyuwangi'],
    ['Banyuwangi Kota station', 'Stasiun Banyuwangi Lama', 'Banyuwangi'],
    ['Ubud Coffee Roasters', 'Ubud Monkey Forest', 'Ubud'],
    ["O'sulloc Tea House Insadong", 'Osulloc Tea House Bukchon', 'Seoul'],
    ['Bebek Tepi Sawah Ubud', 'Bebek Tepi Sawah Kuta', 'Bali'],
    ['The beach', 'Kuta Beach'],
    ['Lunch at a warung', 'Warung Biah Biah'],
  ])('does not take %s to be %s', (asked, found, city?: string) => {
    expect(isMeant(asked, found, city)).toBe(false);
  });
});
