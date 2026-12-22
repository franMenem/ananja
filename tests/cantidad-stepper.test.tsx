// @vitest-environment jsdom
// Lo que se escribe en un campo de cantidad es lo que queda. Tecla por tecla.
import { act, useEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";

import { CantidadStepper } from "@/components/cantidad-stepper";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let el: HTMLDivElement | null = null;
/** Lo que tiene el formulario. */
let guardado = 0;

type Opciones = { inicial?: number; min?: number; max?: number; recortar?: (n: number) => number };

function Padre({ inicial = 1, min, max, recortar = (n) => n }: Opciones) {
  const [valor, setValor] = useState(inicial);
  useEffect(() => {
    guardado = valor;
  });
  return <CantidadStepper value={valor} onChange={(n) => setValor(recortar(n))} min={min} max={max} />;
}

async function montar(opciones: Opciones = {}) {
  el = document.createElement("div");
  document.body.appendChild(el);
  root = createRoot(el);
  await act(async () => root!.render(<Padre {...opciones} />));
}

afterEach(() => {
  act(() => root?.unmount());
  el?.remove();
  root = null;
  el = null;
});

const campo = () => el!.querySelector("input")!;
const enfocar = () => act(async () => campo().focus());
const escribir = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;

/** Una tecla por vez, sobre lo seleccionado o donde haya quedado el cursor. */
async function teclear(...teclas: string[]) {
  for (const tecla of teclas) {
    await act(async () => {
      const c = campo();
      const { value } = c;
      const fin = c.selectionEnd!;
      let desde = c.selectionStart!;
      if (tecla === "Backspace" && desde === fin) desde = Math.max(desde - 1, 0);
      const letra = tecla === "Backspace" ? "" : tecla;
      escribir.call(c, value.slice(0, desde) + letra + value.slice(fin));
      c.setSelectionRange(desde + letra.length, desde + letra.length);
      c.dispatchEvent(new Event("input", { bubbles: true }));
    });
    // En todo momento lo que se ve es lo que tiene el formulario.
    expect(campo().value).toBe(String(guardado));
  }
}
const alFinal = () => campo().setSelectionRange(campo().value.length, campo().value.length);
const todoSeleccionado = () => campo().selectionStart === 0 && campo().selectionEnd === campo().value.length;
const boton = (nombre: string) => el!.querySelector<HTMLButtonElement>(`button[aria-label="${nombre}"]`)!;

describe("CantidadStepper: escribir a mano", () => {
  it("con mínimo 1, borrar «10» y escribir 12 deja 12", async () => {
    await montar({ inicial: 10, min: 1 });
    alFinal();
    await teclear("Backspace", "Backspace", "1", "2");
    expect(guardado).toBe(12);
  });

  it("con 1, borrar y escribir 12 deja 12", async () => {
    await montar({ min: 1 });
    alFinal();
    await teclear("Backspace", "1", "2");
    expect(guardado).toBe(12);
  });

  it("vaciar muestra el mínimo, seleccionado", async () => {
    await montar({ min: 1 });
    alFinal();
    await teclear("Backspace");
    expect(campo().value).toBe("1");
    expect(guardado).toBe(1);
    expect(todoSeleccionado()).toBe(true);
  });

  it("escribir 0 y después 5 deja 5", async () => {
    await montar({ inicial: 3, min: 1 });
    campo().select();
    await teclear("0");
    expect(todoSeleccionado()).toBe(true);
    await teclear("5");
    expect(guardado).toBe(5);
  });

  it("entrar al campo que dice 1 y escribir 12 deja 12", async () => {
    await montar({ min: 1 });
    await enfocar();
    await teclear("1", "2");
    expect(guardado).toBe(12);
  });

  it("con mínimo 0, borrar y escribir 12 deja 12", async () => {
    await montar({ inicial: 7 });
    alFinal();
    await teclear("Backspace", "1", "2");
    expect(guardado).toBe(12);
  });

  it("con mínimo 0, vaciar deja 0 y lo que sigue lo reemplaza", async () => {
    await montar({ inicial: 7 });
    alFinal();
    await teclear("Backspace");
    expect(guardado).toBe(0);
    await teclear("4");
    expect(guardado).toBe(4);
  });

  it("un cero adelante no selecciona: se sigue escribiendo", async () => {
    await montar({ inicial: 0 });
    alFinal();
    await teclear("1");
    expect(todoSeleccionado()).toBe(false);
    campo().setSelectionRange(0, 0);
    await teclear("0");
    expect(todoSeleccionado()).toBe(false);
  });

  it("pasar el máximo deja el máximo seleccionado", async () => {
    await montar({ min: 1, max: 5 });
    await enfocar();
    await teclear("1", "2");
    expect(guardado).toBe(5);
    expect(todoSeleccionado()).toBe(true);
    await teclear("3");
    expect(guardado).toBe(3);
  });

  it("con máximo 0 y mínimo 1 queda 0", async () => {
    await montar({ inicial: 0, min: 1, max: 0 });
    await enfocar();
    await teclear("4");
    expect(guardado).toBe(0);
    await teclear("Backspace");
    expect(guardado).toBe(0);
  });

  it("vaciar y tocar «+» deja 2", async () => {
    await montar({ min: 1 });
    alFinal();
    await teclear("Backspace");
    await act(async () => boton("Sumar una unidad").click());
    expect(campo().value).toBe("2");
    expect(guardado).toBe(2);
  });

  it("si el formulario recorta por su cuenta, se ve su valor y queda seleccionado", async () => {
    await montar({ inicial: 4, recortar: (n) => Math.max(n, 3) });
    await enfocar();
    await teclear("1");
    expect(campo().value).toBe("3");
    expect(todoSeleccionado()).toBe(true);
    await teclear("8");
    expect(guardado).toBe(8);
  });
});

describe("CantidadStepper: tocar el campo", () => {
  const raton = (tipo: string) => {
    const evento = new MouseEvent(tipo, { bubbles: true, cancelable: true });
    act(() => void campo().dispatchEvent(evento));
    return evento;
  };

  it("el primer toque selecciona todo y el mouseup no lo deshace", async () => {
    await montar({ inicial: 10 });
    raton("mousedown");
    await enfocar();
    expect(todoSeleccionado()).toBe(true);
    campo().setSelectionRange(1, 1); // lo que hacen algunos navegadores antes del mouseup
    expect(raton("mouseup").defaultPrevented).toBe(true);
    expect(todoSeleccionado()).toBe(true);
  });

  it("el segundo toque deja poner el cursor", async () => {
    await montar({ inicial: 10 });
    raton("mousedown");
    await enfocar();
    raton("mouseup");
    raton("mousedown");
    campo().setSelectionRange(1, 1);
    expect(raton("mouseup").defaultPrevented).toBe(false);
    expect(campo().selectionStart).toBe(1);
  });

  it("después de entrar con Tab, un clic deja poner el cursor", async () => {
    await montar({ inicial: 10 });
    await enfocar();
    expect(todoSeleccionado()).toBe(true);
    raton("mousedown");
    campo().setSelectionRange(1, 1);
    expect(raton("mouseup").defaultPrevented).toBe(false);
  });
});
