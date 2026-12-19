'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { align } = require('../src/align');

function apply(text, wanted) {
  const lines = text.split('\n');
  for (const c of align(text, wanted)) lines[c.line] = c.text;
  return lines.join('\n');
}

test('fonctions, constructeur et destructeur en colonnes', () => {
  const input = [
    'class Net {',
    '  public:',
    '        Net( Cell* );',
    '   ~Net();',
    '  static Net* find(const std::string&);',
    '    inline const std::vector<Node*>& getNodes() const;',
    '  void add(Node*);   // ajoute',
    '};',
  ].join('\n');
  assert.strictEqual(apply(input), [
    'class Net {',
    '  public:',
    '                                     Net      ( Cell* );',
    '                                    ~Net      ();',
    '    static       Net*                find     (const std::string&);',
    '    inline const std::vector<Node*>& getNodes () const;',
    '                 void                add      (Node*);   // ajoute',
    '};',
  ].join('\n'));
});

test('attributs, avec deux espaces entre les colonnes', () => {
  const input = 'class C {\n  static std::vector<C*> all_;\n     unsigned int id_ = 0;\n};';
  assert.strictEqual(apply(input), [
    'class C {',
    '    static  std::vector<C*>  all_;',
    '            unsigned int     id_ = 0;',
    '};',
  ].join('\n'));
});

test('définitions inline hors de la classe', () => {
  const input = [
    'namespace N {',
    '  inline const std::string& C::getName() const { return name_; }',
    '  inline int C::id() const { return id_; }',
    '}',
  ].join('\n');
  assert.strictEqual(apply(input), [
    'namespace N {',
    '  inline const std::string& C::getName () const { return name_; }',
    '  inline       int          C::id      () const { return id_; }',
    '}',
  ].join('\n'));
});

test('ne touche ni les corps de fonction ni les lignes ambiguës', () => {
  const input = [
    '#define X(a) a;',
    'class Node;',
    'void f()',
    '{',
    '  int   a = 1;',
    '  foo(a);',
    '}',
    '/* int    commentaire; */',
    'void g( int a,',
    '        int b );',
  ].join('\n');
  assert.strictEqual(apply(input), input);
});

test('opérateurs, et sélection partielle', () => {
  const input = 'class C {\n  bool operator==(const C&) const;\n  C& operator=(const C&);\n       int x_;\n};';
  assert.strictEqual(apply(input, (n) => n === 1 || n === 2), [
    'class C {',
    '    bool operator== (const C&) const;',
    '    C&   operator=  (const C&);',
    '       int x_;',
    '};',
  ].join('\n'));
});

test('un second passage ne change rien', () => {
  const input = 'class C {\n public:\n C();\n ~C();\n virtual void run(int n = 0) = 0;\n private:\n char buf_[8];\n};';
  const once = apply(input);
  assert.strictEqual(apply(once), once);
});

test('conserve un écart régulier avant les parenthèses', () => {
  const input = ['class C {', '  public:', '    void run      ();', '    int  size     () const;', '};'].join(`
`);
  assert.strictEqual(apply(input), input);
});

test('attributs alignés section par section, friend intact', () => {
  const input = [
    'class C {',
    '  public:',
    '    static const size_t noid;',
    '    friend std::ostream& operator<< ( std::ostream&, const C& );',
    '  protected:',
    '    size_t  id_;',
    '    Term*   term_;',
    '};',
  ].join(`
`);
  assert.strictEqual(apply(input), input);
});

test('définitions inline dont le corps est à la ligne suivante', () => {
  const input = [
    'namespace N {',
    '  inline  Point& Point::setX ( int x )  { x_ = x; return *this; }',
    '  inline  std::ostream& operator<< ( std::ostream& s, const Point& p )',
    '  { s << p.getX(); return s; }',
    '  inline Point::Point () : x_(0)',
    '  { }',
    '  Point::Point ( int x )',
    '  { }',
    '}',
  ].join('\n');
  const out = apply(input).split('\n');
  const col = (l) => l.indexOf('(');
  assert.strictEqual(col(out[1]), col(out[2]));
  assert.strictEqual(col(out[1]), col(out[4]));
  assert.strictEqual(out[6], input.split('\n')[6], 'une définition non inline reste intacte');
  assert.strictEqual(out[3], input.split('\n')[3]);
});

test('les étoiles et les références sont collées au type', () => {
  const input = ['struct S {', '  int *p;', '  char * * argv;', '  std::string &ref;', '};'].join('\n');
  const want = ['struct S {', '    int*          p;', '    char**        argv;', '    std::string&  ref;', '};'].join('\n');
  assert.strictEqual(apply(input), want);
  assert.strictEqual(apply(want), want);
});
