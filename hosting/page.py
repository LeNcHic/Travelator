import streamlit as st

st.set_page_config(page_title="Travelator — путешествия по Китаю", layout="wide")
st.html("""
<style>
    [data-testid="stMainBlockContainer"] { max-width: none; padding: 3.75rem 0 0; }
    .st-key-travelator_view { height: calc(100dvh - 3.75rem); }
    .st-key-travelator_view iframe { height: calc(100dvh - 3.75rem); width: 100%; border: 0; }
</style>
""")
with st.container(key="travelator_view"):
    # A srcdoc inherits the Streamlit page's base URL, including its cloud proxy prefix.
    st.iframe('<meta http-equiv="refresh" content="0; url=travelator/">', height="stretch")
