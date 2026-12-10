import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { ImportScreen } from '../screens/ImportScreen';
import { makeServices } from './helpers/appTestHarness';

// El botón del temario de ejemplo solo existe en el canal de pruebas.
jest.mock('../services/appVariant', () => ({
  IS_TEST_BUILD: true,
  IS_DEMO_BUILD: false,
  BUILD_INFO: { variant: 'test', build: '7', version: '1.0.0' },
  parseBuildInfo: () => ({ variant: 'test', build: '7', version: '1.0.0' }),
}));

describe('ImportScreen en el banco de pruebas', () => {
  it('carga el temario de ejemplo y lo deja en la biblioteca', async () => {
    await render(<ImportScreen services={makeServices()} now={() => 1000} />);

    await waitFor(() => expect(screen.getByText('Adjuntar temario')).toBeTruthy());
    fireEvent.press(screen.getByText('Cargar temario de ejemplo'));

    await waitFor(() => expect(screen.getByText('temario-ejemplo')).toBeTruthy());
  });
});
