const test = require('node:test');
const assert = require('node:assert');
const { members } = require('../src/members');

test('range les membres par classe avec accès et type', () => {
  const classes = members([
    'namespace Netlist {',
    'class Cell;',
    'class Net {',
    '    private : ',
    '      std::string  name_;  // nom',
    '    public : ',
    '      const std::string&  getName () const;',
    '};',
    '}',
  ].join('\r\n'));
  assert.deepStrictEqual(classes, [{
    name: 'Net',
    line: 2,
    attributes: [{ name: 'name_', sign: '-', type: 'std::string', line: 4 }],
    methods: [{ name: 'getName() const', sign: '+', type: 'const std::string&', line: 6 }],
  }]);
});

test('struct publique, déclarations groupées, enum, friend, corps en ligne', () => {
  const [p] = members(`struct P {
    enum Kind { A=1, B=2 };
    int x_, y_ = 0;
    std::map<int, int> m_{};
    P () : x_(0), y_{0} { x_ = 1; }
    ~P ();
    P&  operator++ ();
    bool operator== ( const P& ) const;
    friend std::ostream& operator<< ( std::ostream&, const P& );
    void f ( int a = 0 )
    {
      int local;
    }
  };`);
  assert.deepStrictEqual(p.attributes.map((a) => `${a.sign} ${a.type} ${a.name}`),
    ['+ int x_', '+ int y_', '+ std::map<int, int> m_']);
  assert.deepStrictEqual(p.methods.map((m) => m.name),
    ['P()', '~P()', 'operator++()', 'operator==(const P&) const', 'f(int a = 0)']);
});
