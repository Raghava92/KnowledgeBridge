package com.knowledgebridge.auth;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class PasswordPolicyTest {
  private static final String EMAIL = "ann@example.com";

  @Test
  void acceptsAStrongPasswordFrom12To75CharactersWithAllFourKinds() {
    assertThat(PasswordPolicy.violation("Correct-Horse-9-Battery", EMAIL)).isNull();
    assertThat(PasswordPolicy.violation("Abcdefgh1!xy", EMAIL)).isNull(); // exactly 12
    assertThat(PasswordPolicy.violation(("Aa1!" + "xyz").repeat(11).substring(0, 75), EMAIL)).isNull(); // exactly 75
  }

  @Test
  void rejectsShortOrMissingPasswords() {
    assertThat(PasswordPolicy.violation("Short1!", EMAIL)).isEqualTo("too-short");
    assertThat(PasswordPolicy.violation("Abcdefgh1!x", EMAIL)).isEqualTo("too-short"); // 11
    assertThat(PasswordPolicy.violation(null, EMAIL)).isEqualTo("too-short");
  }

  @Test
  void rejectsPasswordsOverSeventyFiveCharacters() {
    assertThat(PasswordPolicy.violation(("Aa1!" + "xyz").repeat(11), EMAIL)).isEqualTo("too-long");
  }

  @Test
  void needsALowerCaseAnUpperCaseANumberAndASymbol() {
    assertThat(PasswordPolicy.violation("ABCDEFGH1!XY", EMAIL)).isEqualTo("needs-lowercase");
    assertThat(PasswordPolicy.violation("abcdefgh1!xy", EMAIL)).isEqualTo("needs-uppercase");
    assertThat(PasswordPolicy.violation("Abcdefgh!!xy", EMAIL)).isEqualTo("needs-number");
    assertThat(PasswordPolicy.violation("Abcdefgh1234", EMAIL)).isEqualTo("needs-symbol");
  }

  @Test
  void onlyCharactersEverySystemAcceptsAreAllowed() {
    for (String bad : new String[] {"Abcdefgh1! xy", "Abcdefgh1!x\"y", "Abcdefgh1!x'y", "Abcdefgh1!x\\y", "Abcdefgh1!x<y", "Abcdefgh1!xéy", "Abcdefgh1!x☃"}) {
      assertThat(PasswordPolicy.violation(bad, EMAIL)).as(bad).isEqualTo("bad-character");
    }
    for (char symbol : PasswordPolicy.SYMBOLS.toCharArray()) {
      assertThat(PasswordPolicy.violation("Abcdefgh1" + symbol + "xyz", EMAIL)).as("symbol " + symbol).isNull();
    }
  }

  @Test
  void rejectsCommonAndLowVarietyPasswords() {
    assertThat(PasswordPolicy.violation("Aa1!Aa1!Aa1!", EMAIL)).isEqualTo("too-common");
  }

  @Test
  void rejectsPasswordsContainingTheAccountName() {
    assertThat(PasswordPolicy.violation("My-Annabel-Secret-1", "annabel@example.com")).isEqualTo("contains-account-name");
  }
}
