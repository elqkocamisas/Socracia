import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { TestDiagnosticsCard } from '../components/TestDiagnosticsCard';
import { importBundledText } from '../services/appServices';
import { DEMO_DOCUMENT_NAME, DEMO_DOCUMENT_TEXT } from '../demo/demoDocument';
import { makeServices, NOW } from './helpers/appTestHarness';

jest.mock('../services/appVariant', () => ({
  IS_TEST_BUILD: true,
  IS_DEMO_BUILD: false,
  BUILD_INFO: { variant: 'test', build: '7', version: '1.0.0' },
  parseBuildInfo: () => ({ variant: 'test', build: '7', version: '1.0.0' }),
}));

describe('TestDiagnosticsCard', () => {
  it('comparte un informe con la biblioteca y la búsqueda medida', async () => {
    const services = makeServices();
    await importBundledText(
      services,
      { fileName: DEMO_DOCUMENT_NAME, text: DEMO_DOCUMENT_TEXT },
      NOW,
    );
    const share = jest.fn(async (_message: string) => undefined);

    await render(
      <TestDiagnosticsCard services={services} now={() => NOW} share={share} />,
    );
    fireEvent.press(screen.getByText('Generar y compartir informe'));

    await waitFor(() => expect(share).toHaveBeenCalled());
    const message = share.mock.calls[0]?.[0] ?? '';
    expect(message).toContain('Informe de Socracia');
    expect(message).toContain('1 documentos');
    expect(message).toContain('silencio administrativo');
    expect(await screen.findByText('Informe generado.')).toBeTruthy();
  });
});
