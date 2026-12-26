/* The compiled size of a firestore.rules text, measured with Google's own rules compiler (it is inside the Firestore emulator jar).
   No key, no network, nothing is published. This is the reference that tools/rules/csize.js (plain node, used by the publisher) is checked against.

     JAR=~/.cache/firebase/emulators/cloud-firestore-emulator-v1.19.8.jar     # `firebase setup:emulators:firestore` downloads it
     javac -proc:none -cp $JAR -d /tmp/cs tools/rules/CompiledSize.java && java -cp $JAR:/tmp/cs CompiledSize a.rules b.rules

   Why this formula: the rules tree the compiler makes, without the source positions except the one on each `allow` condition and without file names in
   those, plus 8 bytes, is EXACTLY the figure Google printed on all three refusals whose text we still have (272,411 / 256,960 / 257,904). */
import com.google.firebase.rules.lang.FirebaseRulesProtoCompiler;
import com.google.firebase.rules.lang.common.FirebaseRulesLangOptions;
import com.google.firebase.rules.runtime.v1.*;
import com.google.firebase.rules.v1.*;
import com.google.protobuf.*;
import java.nio.file.*;
import java.util.*;

public class CompiledSize {
  static Message bare(Message m, boolean top) {
    Message.Builder b = m.toBuilder();
    for (Map.Entry<Descriptors.FieldDescriptor, Object> e : m.getAllFields().entrySet()) {
      Descriptors.FieldDescriptor f = e.getKey();
      if (f.getJavaType() != Descriptors.FieldDescriptor.JavaType.MESSAGE) continue;
      boolean allow = m instanceof Permission && f.getName().equals("allow");
      if (f.getMessageType().getName().equals("SourcePosition")) {
        if (top) b.setField(f, ((SourcePosition) e.getValue()).toBuilder().clearFileName().build()); else b.clearField(f);
      } else if (f.isRepeated()) {
        List<Object> l = new ArrayList<>();
        for (Object o : (List<?>) e.getValue()) l.add(bare((Message) o, false));
        b.setField(f, l);
      } else b.setField(f, bare((Message) e.getValue(), allow));
    }
    return b.build();
  }
  public static void main(String[] a) throws Exception {
    for (String f : a) {
      String s = new String(Files.readAllBytes(Paths.get(f)), "UTF-8");
      Source src = Source.newBuilder().addFiles(com.google.firebase.rules.v1.File.newBuilder().setName("firestore.rules").setContent(s)).build();
      com.google.firebase.rules.lang.CompileResult r = FirebaseRulesProtoCompiler.createStandalone(FirebaseRulesLangOptions.builder().allowTernaryOperator(true).build()).compile(src);
      for (Issue i : r.getIssues()) if (i.getSeverity() == Issue.Severity.ERROR) System.err.println(f + ":" + i.getSourcePosition().getLine() + " " + i.getDescription());
      System.out.println(f + " " + (r.hasCompilationError() ? "DOES NOT COMPILE" : String.valueOf(bare(r.getRulesetAst(), false).getSerializedSize() + 8)));
    }
  }
}
