import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from '@testing-library/react';
import { fromAny } from '@total-typescript/shoehorn';
import type { ComponentProps } from 'react';
import { render } from '@/test/utils/testUtils';
import { uploadDogPhoto, uploadProfilePhoto } from '@/services/imageUploadService';
import { DogEditPanel } from './DogEditPanel';
import { AddDogPanel } from './AddDogPanel';
import { createInitialFormData } from './AddDogPanel/types';
import { dogToFormData } from './DogEditPanel.helpers';
import { userToFormData } from './UserEditPanel.helpers';
import { userDataWithPhoto } from './userPhotoSave';

// MYK9-3519: a chosen photo goes to storage and only its address reaches the row.
const captured = vi.hoisted(() => ({ onSave: null as unknown }));
const { addDog } = vi.hoisted(() => ({ addDog: vi.fn() }));

vi.mock('./EditPanelWrapper', async importOriginal => {
  const actual = await importOriginal<typeof import('./EditPanelWrapper')>();
  const Real = actual.EditPanelWrapper;
  return {
    ...actual,
    EditPanelWrapper: (props: { onSave: unknown }) => {
      captured.onSave = props.onSave;
      return <Real {...(props as ComponentProps<typeof Real>)} />;
    },
  };
});
vi.mock('@/hooks/useDogStoreCompat', () => ({
  useDogStoreCompat: () => ({
    addDog,
    addDogOfflineFirst: vi.fn(),
    dogs: [],
    isLoading: false,
    error: null,
  }),
}));
vi.mock('@/services/imageUploadService', async importOriginal => ({
  ...(await importOriginal<typeof import('@/services/imageUploadService')>()),
  uploadDogPhoto: vi.fn(),
  uploadProfilePhoto: vi.fn(),
}));

const URL_OK = 'https://cdn.test/images/photo.jpg';
const LEGACY = 'data:image/png;base64,iVBORw0KGgo=';
const file = new File(['x'], 'photo.jpg', { type: 'image/jpeg' });
const pendingPhoto = { file, previewUrl: 'data:image/jpeg;base64,eA==' };

async function save(data: unknown) {
  const run = captured.onSave as (d: unknown, c: unknown) => Promise<void>;
  await act(async () => {
    await run(data, { runSelfNavigation: (fn: () => void) => fn() });
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(uploadDogPhoto).mockResolvedValue({ success: true, url: URL_OK });
  vi.mocked(uploadProfilePhoto).mockResolvedValue({ success: true, url: URL_OK });
  addDog.mockResolvedValue(fromAny({ id: 'dog-1', callName: 'Liddle', name: 'Liddle' }));
});

describe('photo saving in the edit panels', () => {
  const dog = { id: 'dog-1', callName: 'Liddle', imageUrl: LEGACY };

  function renderEdit(onSave: (data: unknown) => Promise<void>) {
    render(
      <DogEditPanel
        open
        onClose={vi.fn()}
        dogId="dog-1"
        dogName="Liddle"
        initialDogData={fromAny(dog)}
        onSave={onSave}
      />
    );
  }

  it('Edit Dog uploads the chosen file and saves its address', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    renderEdit(onSave);
    await save({ ...dogToFormData(fromAny(dog)), pendingPhoto });
    expect(uploadDogPhoto).toHaveBeenCalledWith('dog-1', file);
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ imageUrl: URL_OK }));
  });

  it('Edit Dog does not write a stored text photo back when another field changes', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    renderEdit(onSave);
    await save({ ...dogToFormData(fromAny(dog)), color: 'red' });
    expect(onSave).toHaveBeenCalledWith(expect.not.objectContaining({ imageUrl: LEGACY }));
  });

  it('Add Dog uploads the chosen file and creates the dog with its address', async () => {
    render(<AddDogPanel open onClose={vi.fn()} onDogCreated={vi.fn()} />);
    await save({
      ...createInitialFormData(),
      callName: 'Liddle',
      gender: 'Female',
      ownerId: 'person-1',
      pendingPhoto,
    });
    expect(uploadDogPhoto).toHaveBeenCalledWith('new', file);
    expect(addDog).toHaveBeenCalledWith(expect.objectContaining({ imageUrl: URL_OK }), {});
  });

  it('Edit Person uploads the chosen file and saves its address', async () => {
    const opened = userToFormData({ firstName: 'Ann', profileImage: LEGACY });
    const { userData } = await userDataWithPhoto({ ...opened, pendingPhoto }, opened, opened);
    expect(uploadProfilePhoto).toHaveBeenCalledWith(file);
    expect(userData.profileImage).toBe(URL_OK);
  });

  it('Edit Person leaves a stored text photo out of an ordinary save', async () => {
    const opened = userToFormData({ firstName: 'Ann', profileImage: LEGACY });
    const { userData } = await userDataWithPhoto(opened, opened, opened);
    expect(userData).not.toHaveProperty('profileImage');
  });
});
