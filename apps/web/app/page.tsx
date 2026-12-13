import { CORE_DEPENDENCIES, OPTIONAL_DEPENDENCIES } from '@xdealer/shared';

export default function HomePage() {
  return (
    <main>
      <h1>XDealer</h1>
      <p>Bootstrap build. No business module is implemented yet.</p>
      <p>Core readiness depends on: {CORE_DEPENDENCIES.join(', ')}.</p>
      <p>Separate capability signals: {OPTIONAL_DEPENDENCIES.join(', ')}.</p>
    </main>
  );
}
