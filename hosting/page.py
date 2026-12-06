import streamlit as st

st.set_page_config(page_title="Travelator — путешествия по Китаю", layout="wide")
st.html("""
<style>
    [data-testid="stMainBlockContainer"] { max-width: none; padding: 3.75rem 0 0; }
    .st-key-travelator_view { height: calc(100dvh - 3.75rem); }
    iframe[src="/travelator/"] { height: calc(100dvh - 3.75rem); width: 100%; border: 0; }
</style>
""")
with st.container(key="travelator_view"):
    st.iframe("/travelator/", height="stretch")
