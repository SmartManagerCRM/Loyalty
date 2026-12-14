/** Safe arithmetic evaluator (no eval): + - * / % parentheses, unary minus, decimals. `%` after a number means /100. */
export function safeCalculate(expr: string): number {
  const s = expr.replace(/,/g, "").replace(/\s+/g, "");
  if (!s || s.length > 200 || !/^[0-9+\-*/().%]+$/.test(s)) throw new Error("bad_expression");
  let i = 0;
  const peek = () => s[i];
  function number(): number {
    const m = /^\d*\.?\d+|^\d+\.?/.exec(s.slice(i));
    if (!m) throw new Error("bad_expression");
    i += m[0].length;
    let v = parseFloat(m[0]);
    while (peek() === "%") { v /= 100; i++; }
    return v;
  }
  function factor(): number {
    if (peek() === "-") { i++; return -factor(); }
    if (peek() === "+") { i++; return factor(); }
    if (peek() === "(") {
      i++;
      let v = expr1();
      if (peek() !== ")") throw new Error("bad_expression");
      i++;
      while (peek() === "%") { v /= 100; i++; }
      return v;
    }
    return number();
  }
  function term(): number {
    let v = factor();
    while (peek() === "*" || peek() === "/") {
      const op = s[i++];
      const r = factor();
      if (op === "/" && r === 0) throw new Error("division_by_zero");
      v = op === "*" ? v * r : v / r;
    }
    return v;
  }
  function expr1(): number {
    let v = term();
    while (peek() === "+" || peek() === "-") v = s[i++] === "+" ? v + term() : v - term();
    return v;
  }
  const out = expr1();
  if (i !== s.length || !Number.isFinite(out)) throw new Error("bad_expression");
  return Math.round(out * 1e9) / 1e9;
}
