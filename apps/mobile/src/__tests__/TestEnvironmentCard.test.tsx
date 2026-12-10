import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { TestEnvironmentCard } from '../components/TestEnvironmentCard';
import { InMemoryTestSettingsStore } from '../services/testSettings';

/** Panel del banco de pruebas: guardar backend, avisar y recargar servicios. */
describe('TestEnvironmentCard', () => {
  async function setup() {
    const store = new InMemoryTestSettingsStore();
    const onReload = jest.fn();
    await render(<TestEnvironmentCard onReload={onReload} store={store} />);
    return { store, onReload };
  }

  /**
   * Escribe en el campo y espera a que el estado se aplique.
   *
   * En React 19 `changeText` no actualiza `props.value` de forma síncrona;
   * pulsar justo después leería el borrador anterior.
   */
  async function fill(text: string): Promise<void> {
    fireEvent.changeText(screen.getByTestId('test-api-url'), text);
    await waitFor(() => expect(screen.getByTestId('test-api-url').props.value).toBe(text));
  }

  it('guarda una URL válida y pide recargar los servicios', async () => {
    const { store, onReload } = await setup();

    await fill('http://10.0.2.2:8787/');
    fireEvent.press(screen.getByText('Guardar backend'));

    await waitFor(async () => {
      expect(await store.load()).toEqual({ apiBaseUrl: 'http://10.0.2.2:8787', offline: false, remoteEmbeddings: false });
    });
    expect(onReload).toHaveBeenCalled();
  });

  it('no guarda una dirección sin esquema y explica por qué', async () => {
    const { store, onReload } = await setup();

    await fill('socracia.onrender.com');
    fireEvent.press(screen.getByText('Guardar backend'));

    expect(await screen.findByText(/http:\/\/ o https:\/\//)).toBeTruthy();
    expect(await store.load()).toEqual({ apiBaseUrl: null, offline: false, remoteEmbeddings: false });
    expect(onReload).not.toHaveBeenCalled();
  });

  it('vaciar el campo devuelve la URL de la compilación', async () => {
    const { store, onReload } = await setup();
    await store.save({ apiBaseUrl: 'http://localhost:8787', offline: false, remoteEmbeddings: false });

    await fill('');
    fireEvent.press(screen.getByText('Guardar backend'));

    await waitFor(async () => {
      expect((await store.load()).apiBaseUrl).toBeNull();
    });
    expect(onReload).toHaveBeenCalled();
  });

  it('el interruptor de modo local se persiste', async () => {
    const { store, onReload } = await setup();

    fireEvent(screen.getByTestId('test-offline'), 'valueChange', true);

    await waitFor(async () => {
      expect((await store.load()).offline).toBe(true);
    });
    expect(onReload).toHaveBeenCalled();
  });
});
