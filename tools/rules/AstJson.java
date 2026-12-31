/* Google's own reading of a rules text (its parser is inside the Firestore emulator jar), as the JSON that chk/deepcheck.js accepts.
   Closes the one gap of a checker with its own parser: that both parsers misread the same thing. No key, no network.
     JAR=~/.cache/firebase/emulators/cloud-firestore-emulator-v1.19.8.jar
     javac -proc:none -cp $JAR -d /tmp/cs tools/rules/AstJson.java
     java -cp $JAR:/tmp/cs AstJson a.rules > a.json; java -cp $JAR:/tmp/cs AstJson b.rules > b.json; node tools/rules/chk/deepcheck.js a.json b.json
   The compiler's warnings go to stderr: both texts must give the same ones. */
import com.google.firebase.rules.lang.FirebaseRulesProtoCompiler;
import com.google.firebase.rules.lang.common.FirebaseRulesLangOptions;
import com.google.firebase.rules.runtime.v1.*;
import com.google.firebase.rules.v1.*;
import java.nio.file.*;
import java.util.*;
import java.util.stream.*;
public class AstJson {
  static String q(String s) { StringBuilder b = new StringBuilder("\""); for (char c : s.toCharArray()) { if (c == '"' || c == '\\') b.append('\\').append(c); else if (c < 32 || c > 126) b.append(String.format("\\u%04x", (int) c)); else b.append(c); } return b.append('"').toString(); }
  static String l(Object... o) { return "[" + Arrays.stream(o).map(String::valueOf).collect(Collectors.joining(",")) + "]"; }
  static String many(String head, List<Expression> e) { return "[" + head + e.stream().map(x -> "," + ex(x)).collect(Collectors.joining()) + "]"; }
  static String ex(Expression e) {
    switch (e.getExpressionCase()) {
      case LITERAL: { Literal t = e.getLiteral(); switch (t.getKindCase()) { case STRING_VALUE: return l(q("str"), q(t.getStringValue())); case BOOL_VALUE: return l(q("const"), q("" + t.getBoolValue())); case NULL_VALUE: return l(q("const"), q("null")); case LONG_VALUE: return l(q("num"), q("" + t.getLongValue())); case DOUBLE_VALUE: return l(q("num"), q("" + t.getDoubleValue())); default: throw new RuntimeException("literal " + t); } }
      case MEMBER: return e.getMember().hasOperand() ? l(q("field"), q(e.getMember().getId().getName()), ex(e.getMember().getOperand())) : l(q("var"), q(e.getMember().getId().getName()));
      case LIST: return many(q("list"), e.getList().getExpressionsList());
      case MAP: { StringBuilder b = new StringBuilder("[\"map\""); for (int i = 0; i < e.getMap().getKeysCount(); i++) b.append(",").append(ex(e.getMap().getKeys(i))).append(",").append(ex(e.getMap().getValues(i))); return b.append("]").toString(); }
      case PATH: return many(q("path"), e.getPath().getSegmentsList().stream().map(s -> { if (s.getKindCase() != com.google.firebase.rules.runtime.v1.Path.PathSegment.KindCase.EXPRESSION) throw new RuntimeException("segment"); return s.getExpression(); }).collect(Collectors.toList()));
      case CALL: { CallExpression c = e.getCall(); String n = c.getFunctionName().getName(), pk = c.getFunctionName().toString().isEmpty() ? "" : pkg(c); List<Expression> a = c.getArgumentsList();
        if (!pk.isEmpty()) return many(q("package") + "," + q(pk + "." + n), a);
        if (n.equals("&&") || n.equals("||")) return many(q(n), a);
        if (n.equals("?")) return many(q("?"), a);
        if (n.equals("is")) return l(q("is"), q(a.get(1).getLiteral().getStringValue()), ex(a.get(0)));
        if (c.hasOperand()) { if (n.equals("in")) return l(q("in"), ex(a.get(0)), ex(c.getOperand())); List<Expression> x = new ArrayList<>(); x.add(c.getOperand()); x.addAll(a); if (n.equals("[]")) return many(q("index"), x); if (n.equals("@range")) return many(q("range"), x); return many(q("method") + "," + q(n), x); }
        if (n.equals("@neg")) return many(q("neg"), a);
        if (!Character.isLetter(n.charAt(0)) && n.charAt(0) != '_') return many(q(n), a);
        return many(q("call") + "," + q(n), a); }
      default: throw new RuntimeException("expression " + e.getExpressionCase()); } }
  static String pkg(CallExpression c) { for (Map.Entry<com.google.protobuf.Descriptors.FieldDescriptor, Object> f : c.getAllFields().entrySet()) if (f.getKey().getName().contains("package")) return ((Identifier) f.getValue()).getName(); return ""; }
  static String fn(Function f) { List<String> lets = new ArrayList<>(); Expression b = f.getBody(); while (b.getExpressionCase() == Expression.ExpressionCase.BINDING) { for (Binding x : b.getBinding().getBindingsList()) lets.add(l(q(x.getId().getName()), ex(x.getBody()))); b = b.getBinding().getBody(); }
    return "{\"name\":" + q(f.getId().getName()) + ",\"params\":[" + f.getParamsIdsList().stream().map(p -> q(p.getName())).collect(Collectors.joining(",")) + "],\"lets\":[" + String.join(",", lets) + "],\"body\":" + ex(b) + "}"; }
  static String node(String path, List<Function> fs, List<Permission> ps, List<MatchRule> ms) { return "{\"path\":" + q(path) + ",\"fns\":[" + fs.stream().map(AstJson::fn).collect(Collectors.joining(",")) + "],\"allows\":[" + ps.stream().map(p -> "{\"methods\":[" + p.getIdsList().stream().map(i -> q(i.getName())).collect(Collectors.joining(",")) + "],\"cond\":" + ex(p.getAllow()) + "}").collect(Collectors.joining(",")) + "],\"kids\":[" + ms.stream().map(m -> node(m.getPath().getSegmentsList().stream().map(AstJson::seg).collect(Collectors.joining()), m.getFunctionsList(), m.getPermissionsList(), m.getMatchRulesList())).collect(Collectors.joining(",")) + "]}"; }
  static String seg(com.google.firebase.rules.runtime.v1.Path.PathSegment s) { switch (s.getKindCase()) { case CAPTURE: return "/{" + s.getCapture().getName() + "}"; case GLOB_CAPTURE: return "/{" + s.getGlobCapture().getName() + "=**}"; default: return "/" + s.getExpression().getLiteral().getStringValue(); } }
  public static void main(String[] a) throws Exception {
    Source src = Source.newBuilder().addFiles(com.google.firebase.rules.v1.File.newBuilder().setName("f").setContent(new String(Files.readAllBytes(Paths.get(a[0])), "UTF-8"))).build();
    com.google.firebase.rules.lang.CompileResult r = FirebaseRulesProtoCompiler.createStandalone(FirebaseRulesLangOptions.builder().allowTernaryOperator(true).build()).compile(src); if (r.hasCompilationError()) throw new Exception("" + r.getIssues());
    for (Issue i : r.getIssues()) System.err.println(i.getSeverity() + " " + i.getSourcePosition().getLine() + ": " + i.getDescription());
    ServiceRule s = r.getRulesetAst().getServiceRules(0); if (r.getRulesetAst().getServiceRulesCount() != 1) throw new Exception("services");
    System.out.println(node("", s.getFunctionsList(), Collections.emptyList(), s.getMatchRulesList())); } }
