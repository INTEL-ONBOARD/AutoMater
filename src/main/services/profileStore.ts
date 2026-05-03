import { randomUUID } from 'node:crypto';
import Store from 'electron-store';
import keytar from 'keytar';
import type { Profile, ProfileInput, ProfileUpdateInput } from '../../shared/types';
import { validateProfileInput, validateProfileUpdateInput } from '../../shared/validation';

type StoreShape = {
  profiles: Profile[];
};

const KEYCHAIN_SERVICE = 'AutoMater';

export class ProfileStore {
  private readonly store = new Store<StoreShape>({
    name: 'profiles',
    defaults: {
      profiles: []
    }
  });

  list(): Profile[] {
    return this.store.get('profiles', []);
  }

  async create(input: ProfileInput): Promise<Profile> {
    const error = validateProfileInput(input);

    if (error) {
      throw new Error(error);
    }

    const now = new Date().toISOString();
    const profile: Profile = {
      id: randomUUID(),
      label: input.label.trim(),
      email: input.email.trim(),
      createdAt: now,
      updatedAt: now
    };

    await keytar.setPassword(KEYCHAIN_SERVICE, this.keychainAccount(profile.id), input.password);
    this.store.set('profiles', [...this.list(), profile]);

    return profile;
  }

  async update(input: ProfileUpdateInput): Promise<Profile> {
    const error = validateProfileUpdateInput(input);

    if (error) {
      throw new Error(error);
    }

    const profiles = this.list();
    const existing = profiles.find((profile) => profile.id === input.id);

    if (!existing) {
      throw new Error('Profile not found.');
    }

    const updated: Profile = {
      ...existing,
      label: input.label.trim(),
      email: input.email.trim(),
      updatedAt: new Date().toISOString()
    };

    if (input.password) {
      await keytar.setPassword(KEYCHAIN_SERVICE, this.keychainAccount(updated.id), input.password);
    }

    this.store.set(
      'profiles',
      profiles.map((profile) => (profile.id === updated.id ? updated : profile))
    );

    return updated;
  }

  async delete(id: string): Promise<void> {
    const profiles = this.list();
    this.store.set(
      'profiles',
      profiles.filter((profile) => profile.id !== id)
    );
    await keytar.deletePassword(KEYCHAIN_SERVICE, this.keychainAccount(id));
  }

  getProfile(id: string): Profile | undefined {
    return this.list().find((profile) => profile.id === id);
  }

  async getPassword(id: string): Promise<string> {
    const password = await keytar.getPassword(KEYCHAIN_SERVICE, this.keychainAccount(id));

    if (!password) {
      throw new Error('Profile password is missing from OS keychain.');
    }

    return password;
  }

  async updatePassword(id: string, password: string): Promise<Profile> {
    const profiles = this.list();
    const existing = profiles.find((profile) => profile.id === id);

    if (!existing) {
      throw new Error('Profile not found.');
    }

    if (password.length < 12) {
      throw new Error('Generated password did not meet the minimum strength requirement.');
    }

    const updated: Profile = {
      ...existing,
      updatedAt: new Date().toISOString()
    };

    await keytar.setPassword(KEYCHAIN_SERVICE, this.keychainAccount(id), password);
    this.store.set(
      'profiles',
      profiles.map((profile) => (profile.id === id ? updated : profile))
    );

    return updated;
  }

  private keychainAccount(profileId: string): string {
    return `profile:${profileId}`;
  }
}
