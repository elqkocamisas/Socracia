import { useState } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { View } from 'react-native';
import {
  DEFAULT_STUDY_OPTIONS,
  FakeLlmProvider,
  LlmExplainer,
  LlmFollowUpGenerator,
  LlmQuestionGenerator,
  err,
  evaluateAnswer,
  inMemoryStorage,
  ok,
  type AnswerEvaluation,
  type AnswerEvaluatorPort,
  type LlmError,
  type Result,
  type SocraticQuestion,
} from '@socracia/core';

import { createServices, type AppServices } from '../services/appServices';
import { ImportScreen } from '../screens/ImportScreen';
import { ProgressScreen } from '../screens/ProgressScreen';
import { StudyScreen } from '../screens/StudyScreen';
import { TestDiagnosticsCard } from '../components/TestDiagnosticsCard';
import type { DocumentPickerPort, FileBytesReader } from '../services/documentImport';

jest.mock('../services/appVariant', () => ({
  IS_TEST_BUILD: true,
  IS_DEMO_BUILD: false,
  BUILD_INFO: { variant: 'test', build: '7', version: '1.0.0' },
  parseBuildInfo: () => ({ variant: 'test', build: '7', version: '1.0.0' }),
}));

const NOW = 1_700_000_000_000;
const NO_PICKER: DocumentPickerPort = { pick: async () => null };
const NO_READER: FileBytesReader = {
  read: async () => err(new Error('sin archivo')),
};
const WRONG = 'No lo sé, me suena pero no sabría explicarlo.';
const PARAPHRASE =
  'Es la serie ordenada de actos con la que la administración prepara y comunica una decisión, con audiencia del interesado.';

class HeuristicEvaluator implements AnswerEvaluatorPort {
  public readonly id = 'heuristic-evaluator';
  private lastAnswer = '';

  public setAnswer(text: string): void {
    this.lastAnswer = text;
  }

  public async evaluate(question: SocraticQuestion): Promise<Result<AnswerEvaluation, LlmError>> {
    return ok(
      evaluateAnswer(
        question,
        { questionId: question.id, text: this.lastAnswer, answeredAt: NOW, latencyMs: 1 },
        DEFAULT_STUDY_OPTIONS.session.thresholds,
      ),
    );
  }
}

function benchServices(evaluator: HeuristicEvaluator): AppServices {
  const llm = new FakeLlmProvider();
  return createServices({
    storage: inMemoryStorage(),
    picker: NO_PICKER,
    reader: NO_READER,
    llm: {
      provider: llm,
      generator: new LlmQuestionGenerator(llm),
      evaluator,
      explainer: new LlmExplainer(llm),
      followUp: new LlmFollowUpGenerator(llm),
    },
  });
}

type Route =
  | { readonly name: 'biblioteca' }
  | { readonly name: 'estudio'; readonly documentId: string }
  | { readonly name: 'progreso' };

function BenchRouter({ services }: { readonly services: AppServices }): React.JSX.Element {
  const [route, setRoute] = useState<Route>({ name: 'biblioteca' });
  return (
    <View>
      {route.name === 'biblioteca' ? (
        <ImportScreen
          services={services}
          now={() => NOW}
          onStudy={(documentId) => setRoute({ name: 'estudio', documentId })}
        />
      ) : null}
      {route.name === 'estudio' ? (
        <StudyScreen
          services={services}
          documentId={route.documentId}
          now={() => NOW}
          onFinish={() => setRoute({ name: 'progreso' })}
        />
      ) : null}
      {route.name === 'progreso' ? (
        <ProgressScreen
          services={services}
          now={() => NOW}
          onBack={() => setRoute({ name: 'biblioteca' })}
        />
      ) : null}
      <TestDiagnosticsCard services={services} now={() => NOW} share={async () => undefined} />
    </View>
  );
}

async function answer(evaluator: HeuristicEvaluator, text: string): Promise<void> {
  evaluator.setAnswer(text);
  fireEvent.changeText(screen.getByLabelText('Tu respuesta'), text);
  await waitFor(() => expect(screen.getByLabelText('Tu respuesta').props.value).toBe(text));
  const submit = screen.queryByText('Responder de nuevo') ?? screen.getByText('Enviar respuesta');
  fireEvent.press(submit);
  await waitFor(() => {
    const input = screen.queryByLabelText('Tu respuesta');
    if (input) {
      expect(input.props.value).toBe('');
    } else {
      expect(screen.getByText('Sesión completada')).toBeTruthy();
    }
  });
}

/** Recorrido completo del banco de pruebas, con el material que trae la app. */
describe('banco de pruebas: recorrido de punta a punta', () => {
  it('carga el ejemplo, pregunta, detecta la laguna y deja informe', async () => {
    const evaluator = new HeuristicEvaluator();
    const services = benchServices(evaluator);

    await render(<BenchRouter services={services} />);

    // 1. El temario de ejemplo entra sin adjuntar nada.
    await waitFor(() => expect(screen.getByText('Cargar temario de ejemplo')).toBeTruthy());
    fireEvent.press(screen.getByText('Cargar temario de ejemplo'));
    await waitFor(() => expect(screen.getByText('temario-ejemplo')).toBeTruthy());

    // 2. La sesión arranca anclada a una fuente del documento.
    fireEvent.press(screen.getByText('Estudiar'));
    await waitFor(() => expect(screen.getByText('Pregunta')).toBeTruthy());
    expect(screen.getByText(/^Fuente:/)).toBeTruthy();

    // 3. Un fallo no se castiga: recibe andamiaje para reintentar.
    await answer(evaluator, WRONG);
    expect(screen.getByText('Pista para pensar')).toBeTruthy();
    await answer(evaluator, WRONG);
    expect(screen.getByText(/Pista para pensar|Te lo explico/)).toBeTruthy();

    // 4. Se cierra el itinerario respondiendo el resto.
    let guard = 0;
    while (screen.queryByLabelText('Tu respuesta') !== null && guard < 60) {
      await answer(evaluator, PARAPHRASE);
      guard += 1;
    }
    await waitFor(() => expect(screen.getByText('Sesión completada')).toBeTruthy());

    // 5. El progreso recoge la laguna del concepto fallado.
    fireEvent.press(screen.getByText('Ver progreso'));
    await waitFor(() => expect(screen.getByText('Lagunas detectadas')).toBeTruthy());
    expect(screen.getAllByText(/con lagunas/).length).toBeGreaterThan(0);

    // 6. El informe cuenta el material y mide la búsqueda.
    fireEvent.press(screen.getByText('Generar y compartir informe'));
    await waitFor(() => expect(screen.getByText('Informe generado.')).toBeTruthy());
  });
});
